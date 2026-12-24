import { createSocket, type Socket } from 'node:dgram'
import { isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'

const PORT = 43762
const GROUP = '239.255.83.66'
const MAGIC = 'unspire-lan/1'
const EXPIRE = 3400

export interface Adapter {
  address: string
  mask: number
  broadcast: string
}

export interface Advert {
  id: string
  name: string
  map: string
  used: number
  capacity: number
  version: string
  port: number
  cert: string
}
export interface Room extends Advert {
  address: string
  local: string
  seen: number
}

function numeric(ip: string) {
  return ip.split('.').reduce((n, octet) => (n << 8) | Number(octet), 0)
}
function local(ip: string) {
  return isIPv4(ip) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(ip)
}
export function adapter(address: string, netmask: string): Adapter | undefined {
  if (!local(address) || !isIPv4(netmask)) return undefined
  const mask = numeric(netmask)
  if (!mask || mask === -1 || mask === -2) return undefined
  const last = numeric(address) | ~mask
  return { address, mask, broadcast: [24, 16, 8, 0].map(n => (last >>> n) & 255).join('.') }
}

export function adapters(): Adapter[] {
  return Object.values(networkInterfaces()).flatMap(addrs =>
    (addrs ?? []).flatMap(({ internal, address, netmask }) => {
      const info = !internal && adapter(address, netmask)
      return info ? [info] : []
    }),
  )
}

export function onLink(net: Adapter, ip: string) {
  return (
    local(ip) &&
    ip !== net.broadcast &&
    (numeric(ip) & net.mask) === (numeric(net.address) & net.mask) &&
    (numeric(ip) & ~net.mask) !== 0
  )
}

export function validName(text: unknown): text is string {
  return (
    typeof text === 'string' &&
    /^[a-zA-Z0-9_][a-zA-Z0-9_ -]{0,14}$/.test(text) &&
    text.trim() === text
  )
}

export function readAdvert(
  bytes: Buffer,
  address: string,
  networks: Adapter[],
  now: number,
): Room | undefined {
  if (bytes.length > 1200) return undefined
  const net = networks.find(a => onLink(a, address))
  if (!net) return undefined
  try {
    const { magic, id, name, map, used, capacity, version, port, cert } = JSON.parse(
      bytes.toString(),
    )
    if (
      magic !== MAGIC ||
      typeof id !== 'string' ||
      !/^[a-f0-9]{32}$/.test(id) ||
      !validName(name) ||
      typeof map !== 'string' ||
      !map ||
      map.length > 64 ||
      !Number.isInteger(capacity) ||
      capacity < 2 ||
      capacity > 8 ||
      !Number.isInteger(used) ||
      used < 1 ||
      used > capacity ||
      typeof version !== 'string' ||
      !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version) ||
      !Number.isInteger(port) ||
      port < 1024 ||
      port > 65535 ||
      typeof cert !== 'string' ||
      !/^[A-Za-z0-9+/]{200,900}={0,2}$/.test(cert)
    )
      return undefined
    // Never dial a destination supplied inside a broadcast.
    return {
      id,
      name,
      map,
      used,
      capacity,
      version,
      port,
      cert,
      address,
      local: net.address,
      seen: now,
    }
  } catch {
    return undefined
  }
}

export function pruneRooms(rooms: Map<string, Room>, now: number) {
  let removed = false
  for (const [id, room] of rooms) {
    if (now - room.seen > EXPIRE) {
      rooms.delete(id)
      removed = true
    }
  }
  return removed
}

export class Discovery {
  readonly rooms = new Map<string, Room>()
  private listener?: Socket
  private binding = new Set<string>()
  private transmit = new Map<string, Socket>()
  private timer?: NodeJS.Timeout
  private networks: Adapter[] = []
  private lastRefresh = 0

  constructor(
    private advert: (address: string) => Advert | undefined,
    private update: () => void,
    private failure: (reason: string) => void,
    private interfaces = adapters,
  ) {}

  start() {
    const socket = createSocket({ type: 'udp4', reuseAddr: true })
    this.listener = socket
    socket.on('error', () =>
      this.failure('LAN discovery is unavailable. Check your network connection.'),
    )
    socket.on('message', (msg, remote) => {
      const room = readAdvert(msg, remote.address, this.networks, Date.now())
      if (!room || room.id === this.advert(room.local)?.id) return
      const old = this.rooms.get(room.id)
      if (old && (old.cert !== room.cert || old.address !== room.address)) return
      if (!old && this.rooms.size >= 64) return
      this.rooms.set(room.id, room)
      if (!old || old.used !== room.used || old.map !== room.map || old.port !== room.port)
        this.update()
    })
    socket.bind(PORT, '0.0.0.0', () => {
      if (!this.listener) return
      this.tick()
      this.timer = setInterval(() => this.tick(), 850)
    })
  }

  private refresh() {
    const networks = this.interfaces()
    for (const old of this.networks) {
      if (networks.some(a => a.address === old.address)) continue
      try {
        this.listener?.dropMembership(GROUP, old.address)
      } catch {
        /* Interface removed. */
      }
      this.transmit.get(old.address)?.close()
      this.transmit.delete(old.address)
    }
    for (const net of networks) {
      if (!this.networks.some(a => a.address === net.address)) {
        try {
          this.listener?.addMembership(GROUP, net.address)
        } catch {
          /* Broadcast still works. */
        }
      }
    }
    if (!this.networks.length && networks.length) this.failure('')
    this.networks = networks
    if (!networks.length)
      this.failure('Connect to a local Wi-Fi or Ethernet network to find games.')
  }

  private tick() {
    const now = Date.now()
    if (now - this.lastRefresh > 4000) {
      this.lastRefresh = now
      this.refresh()
    }
    if (pruneRooms(this.rooms, now)) this.update()
    this.announce()
  }

  announce() {
    for (const net of this.networks) {
      const data = this.advert(net.address)
      if (!data) continue
      const bytes = Buffer.from(JSON.stringify({ magic: MAGIC, ...data }))
      const existing = this.transmit.get(net.address)
      const send = (s: Socket) => {
        s.send(bytes, PORT, net.broadcast, () => {})
        s.send(bytes, PORT, GROUP, () => {})
      }
      if (existing) {
        send(existing)
        continue
      }
      if (this.binding.has(net.address)) continue
      this.binding.add(net.address)
      const socket = createSocket('udp4')
      const discard = () => {
        this.binding.delete(net.address)
        if (this.transmit.get(net.address) === socket) this.transmit.delete(net.address)
        try {
          socket.close()
        } catch {
          /* The network adapter disappeared. */
        }
      }
      socket.on('error', discard)
      socket.bind(0, net.address, () => {
        this.binding.delete(net.address)
        if (!this.listener || !this.networks.some(a => a.address === net.address)) return discard()
        try {
          socket.setTTL(1)
          socket.setBroadcast(true)
          socket.setMulticastTTL(1)
          socket.setMulticastInterface(net.address)
        } catch {
          discard()
          return
        }
        this.transmit.set(net.address, socket)
        send(socket)
      })
    }
  }

  close() {
    clearInterval(this.timer)
    if (this.listener) {
      try {
        this.listener.close()
      } catch {
        /* The bind failed. */
      }
    }
    this.listener = undefined
    for (const socket of this.transmit.values()) socket.close()
    this.transmit.clear()
    this.rooms.clear()
  }
}
