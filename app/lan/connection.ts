import { X509Certificate } from 'node:crypto'
import type { IncomingMessage } from 'node:http'
import { createServer } from 'node:https'
import { Socket } from 'node:net'
import type { PeerCertificate } from 'node:tls'
import { WebSocket, WebSocketServer } from 'ws'
import { type Adapter, onLink, type Room } from './discovery'
import { MAX_BYTES } from './map'

export function connect(room: Room) {
  const pin = new X509Certificate(Buffer.from(room.cert, 'base64'))
  const options = {
    localAddress: room.local,
    servername: 'localhost',
    ca: pin.toString(),
    checkServerIdentity: (_: string, cert: PeerCertificate) =>
      pin.raw.equals(cert.raw) ? undefined : new Error('Host changed.'),
    minVersion: 'TLSv1.3',
    handshakeTimeout: 5000,
    perMessageDeflate: false,
    maxPayload: MAX_BYTES,
  }
  return new WebSocket('wss://' + room.address + ':' + room.port + '/lan', options)
}

export async function listen(
  net: Adapter,
  identity: { cert: string; key: string },
  accept: (socket: WebSocket, address: string) => void,
) {
  const server = createServer(
    {
      cert: identity.cert,
      key: identity.key,
      minVersion: 'TLSv1.3',
      handshakeTimeout: 5000,
      headersTimeout: 6000,
    },
    (_, response) => response.writeHead(404).end(),
  )
  server.maxConnections = 16
  server.setTimeout(10000)
  server.on('connection', socket => {
    if (!(socket instanceof Socket) || !onLink(net, socket.remoteAddress ?? '')) socket.destroy()
  })
  const ws = new WebSocketServer({
    server,
    path: '/lan',
    maxPayload: 4096,
    perMessageDeflate: false,
    verifyClient: ({ req }: { req: IncomingMessage }) =>
      !req.headers.origin && onLink(net, req.socket.remoteAddress ?? ''),
  })
  ws.on('connection', socket => accept(socket, net.address))
  const close = () => {
    for (const socket of ws.clients) socket.terminate()
    ws.close()
    server.close()
    server.closeAllConnections()
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, net.address, () => resolve())
    })
    const endpoint = server.address()
    if (!endpoint || typeof endpoint === 'string') throw new Error('Could not listen.')
    return { address: net.address, port: endpoint.port, close }
  } catch {
    close()
    return undefined
  }
}

export function watch(
  socket: WebSocket,
  receive: (bytes: Buffer, binary: boolean) => void,
  closed: () => void,
) {
  let last = Date.now()
  // A host can send roster updates for all eight seats in the same interval.
  const limit = 128
  let credit = limit
  const timer = setInterval(() => {
    if (Date.now() - last > 15000) socket.terminate()
    else if (socket.readyState === WebSocket.OPEN) socket.ping()
    credit = limit
  }, 4000)
  socket.on('pong', () => {
    last = Date.now()
  })
  socket.on('error', () => socket.terminate())
  socket.on('close', () => {
    clearInterval(timer)
    closed()
  })
  socket.on('message', (bytes, binary) => {
    try {
      if (!Buffer.isBuffer(bytes) || (!binary && bytes.length > 4096) || --credit < 0)
        throw new Error()
      receive(bytes, binary)
    } catch {
      socket.terminate()
    }
  })
}
