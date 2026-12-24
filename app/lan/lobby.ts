import { randomBytes, randomInt, randomUUID } from 'node:crypto'
import path from 'node:path'
import type { WebSocket } from 'ws'
import type { ReportedGameStatus } from '../../common/games/game-status'
import type { RaceChar } from '../../common/races'
import type { ActiveGameManager } from '../game/active-game-manager'
import type { MapStore } from '../game/map-store'
import { connect, listen, watch } from './connection'
import { adapters, type Advert, type Room, validName } from './discovery'
import { type Launch, launchGame, type Seat, validLaunch, validRace, validSeats } from './game'
import { cachedMap, type LanMap, prepareMap, readLocalMap } from './map'
import { launchRelay, makeIdentity } from './relay'

interface Guest {
  socket: WebSocket
  key: string
  seat: Seat
  sent: boolean
}

function send(socket: WebSocket, message: object) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message))
}

export interface Dependencies {
  manager: ActiveGameManager
  store: MapStore
  executable: string
  version: string
  changed: () => void
  ended: (reason: string) => void
}

// Each lobby owns exactly one set of listeners, one ephemeral identity and at most one game.
export class Lobby {
  private readonly id = randomBytes(16).toString('hex')
  private readonly key: string
  private readonly self: Seat
  private closed = false
  private timer?: NodeJS.Timeout
  private map?: LanMap
  private mapBytes?: Buffer
  private cert = ''
  private bind = ''
  private servers: Array<NonNullable<Awaited<ReturnType<typeof listen>>>> = []
  private guests: Guest[] = []
  private host?: WebSocket
  private seats: Seat[] = []
  private local = 0
  private requestedReady = false
  private relay?: ReturnType<typeof launchRelay>
  private gameId?: string
  private playing = false
  private finished = false
  private status = 'Opening lobby…'

  constructor(
    private deps: Dependencies,
    name: string,
    race: RaceChar,
    private classic = false,
  ) {
    if (!validName(name) || !validRace(race))
      throw new Error('Choose a name with 1–15 letters, numbers, spaces, dashes or underscores.')
    this.key = deps.manager.generateNetcodeV2SessionKeys()
    this.self = { name, race, ready: true, loaded: true }
    this.seats = [this.self]
    deps.manager.on('gameStatus', this.gameStatus)
    deps.manager.on('gameProcessEnded', this.gameEnded)
  }

  get active() {
    return !!this.relay || !!this.gameId
  }

  state() {
    return {
      hosting: !this.host,
      map: this.map,
      classic: this.classic,
      players: this.seats,
      local: this.local,
      status: this.status,
      active: this.active,
      canStart: this.canStart(),
      ready: this.requestedReady,
    }
  }

  private canStart() {
    return (
      !this.host &&
      !this.active &&
      this.guests.length > 0 &&
      this.guests.every(g => g.seat.ready && g.seat.loaded && g.socket.readyState === g.socket.OPEN)
    )
  }

  advert(address: string): Advert | undefined {
    const server = this.servers.find(s => s.address === address)
    if (!server || this.closed || this.active || !this.map || (this.bind && address !== this.bind))
      return undefined
    return {
      id: this.id,
      name: this.self.name,
      map: this.map.name,
      used: this.seats.length,
      capacity: this.map.slots,
      version: this.deps.version,
      port: server.port,
      cert: this.cert,
    }
  }

  async open(file: string) {
    const format = path.extname(file).toLowerCase().slice(1)
    if (format !== 'scm' && format !== 'scx') throw new Error('Select an SCM or SCX map.')
    this.mapBytes = await readLocalMap(file)
    this.map = await prepareMap(this.deps.store, this.mapBytes, format)
    const identity = await makeIdentity(this.deps.executable)
    this.cert = identity.der
    const servers = await Promise.all(
      adapters().map(net => listen(net, identity, (ws, address) => this.accept(ws, address))),
    )
    for (const server of servers) {
      if (!server) continue
      if (this.closed) server.close()
      else this.servers.push(server)
    }
    if (this.closed) return
    if (!this.servers.length) throw new Error('Connect to a local network before hosting.')
    this.broadcast()
  }

  private broadcast() {
    if (this.closed || this.active) return
    this.seats = [this.self, ...this.guests.map(g => g.seat)]
    if (this.canStart()) this.status = 'All players ready'
    else
      this.status = this.guests.length
        ? 'Waiting for players to ready up'
        : 'Waiting for players to join'
    for (const g of this.guests) send(g.socket, { type: 'seats', players: this.seats })
    this.deps.changed()
  }

  private accept(socket: WebSocket, address: string) {
    let guest: Guest | undefined
    const timeout = setTimeout(() => socket.terminate(), 8000)
    watch(
      socket,
      (bytes, binary) => {
        if (binary || this.closed || this.active) return socket.terminate()
        const msg = JSON.parse(bytes.toString())
        if (!guest) {
          if (
            msg.type !== 'hello' ||
            msg.id !== this.id ||
            msg.version !== this.deps.version ||
            !validName(msg.name) ||
            !validRace(msg.race) ||
            typeof msg.key !== 'string' ||
            !/^[a-zA-Z0-9+/]{43}=$/.test(msg.key) ||
            this.key === msg.key ||
            this.guests.some(g => g.key === msg.key) ||
            !this.map ||
            this.seats.length >= this.map.slots ||
            (this.bind && this.bind !== address)
          )
            return socket.close(4000)
          if (this.seats.some(p => p.name.toLowerCase() === msg.name.toLowerCase()))
            return socket.close(4001)
          clearTimeout(timeout)
          this.bind = address
          guest = {
            socket,
            key: msg.key,
            seat: { name: msg.name, race: msg.race, ready: false, loaded: false },
            sent: false,
          }
          this.guests.push(guest)
          send(socket, {
            type: 'map',
            hash: this.map.hash,
            format: this.map.format,
            classic: this.classic,
          })
        } else if (msg.type === 'need' && !guest.sent && !guest.seat.loaded) {
          guest.sent = true
          socket.send(this.mapBytes!, { binary: true })
          return
        } else if (msg.type === 'loaded' && msg.hash === this.map?.hash && !guest.seat.loaded) {
          guest.seat.loaded = true
        } else if (msg.type === 'ready' && guest.seat.loaded && typeof msg.value === 'boolean') {
          guest.seat.ready = msg.value
        } else if (msg.type === 'race' && validRace(msg.value)) {
          guest.seat.race = msg.value
          guest.seat.ready = false
        } else return socket.terminate()
        this.broadcast()
      },
      () => {
        clearTimeout(timeout)
        if (!guest || this.closed) return
        this.guests = this.guests.filter(g => g !== guest)
        if (!this.guests.length) this.bind = ''
        if (this.active) {
          if (!this.playing) this.close('A player disconnected before the match began.')
          else if (this.finished && !this.guests.length) this.close()
        } else this.broadcast()
      },
    )
  }

  join(room: Room) {
    if (room.version !== this.deps.version || room.used >= room.capacity)
      throw new Error('This game is full or uses another version.')
    const socket = (this.host = connect(room))
    this.bind = room.address
    this.local = -1
    this.seats = []
    this.status = 'Connecting to ' + room.name + '…'
    this.timer = setTimeout(
      () => this.close('The map transfer timed out. Try joining again.'),
      60000,
    )
    let offered = false
    let receiveMap: ((bytes: Buffer) => void) | undefined
    let rejected = false
    socket.on('open', () =>
      send(socket, {
        type: 'hello',
        id: room.id,
        version: room.version,
        name: this.self.name,
        race: this.self.race,
        key: this.key,
      }),
    )
    socket.on('close', code => {
      rejected = code === 4001
    })
    watch(
      socket,
      (bytes, binary) => {
        if (this.closed || this.active) return
        if (binary && receiveMap) {
          const receive = receiveMap
          receiveMap = undefined
          receive(bytes)
          return
        }
        if (binary) return socket.terminate()
        const msg = JSON.parse(bytes.toString())
        if (
          msg.type === 'map' &&
          !offered &&
          typeof msg.hash === 'string' &&
          /^[a-f0-9]{64}$/.test(msg.hash) &&
          (msg.format === 'scx' || msg.format === 'scm') &&
          typeof msg.classic === 'boolean'
        ) {
          offered = true
          this.classic = msg.classic
          this.status = 'Checking map…'
          const verify = async (data: Buffer) => {
            this.map = await prepareMap(this.deps.store, data, msg.format, msg.hash)
            if (this.closed) return
            if (this.map.slots !== room.capacity || this.map.name !== room.map)
              return this.close('The advertised map changed.')
            clearTimeout(this.timer)
            this.status = 'Choose your race and ready up'
            send(socket, { type: 'loaded', hash: this.map.hash })
            this.deps.changed()
          }
          const fail = () =>
            this.close('Could not verify this map. Ask the host to choose another.')
          cachedMap(this.deps.store, msg.hash, msg.format)
            .then(cached => {
              if (this.closed) return
              if (cached) {
                verify(cached).catch(fail)
                return
              }
              this.status = 'Receiving map from ' + room.name + '…'
              receiveMap = data => {
                verify(data).catch(fail)
              }
              send(socket, { type: 'need' })
              this.deps.changed()
            })
            .catch(fail)
        } else if (
          msg.type === 'seats' &&
          offered &&
          validSeats(msg.players, room.capacity) &&
          msg.players[0].name === room.name
        ) {
          this.seats = msg.players
          this.local = this.seats.findIndex(p => p.name === this.self.name)
          if (this.local < 1) return socket.terminate()
        } else if (
          msg.type === 'start' &&
          this.map &&
          this.requestedReady &&
          this.local > 0 &&
          this.seats.every(p => p.ready && p.loaded) &&
          this.seats[this.local].race === this.self.race &&
          validLaunch(msg)
        ) {
          this.launch(msg)
        } else return socket.terminate()
        this.deps.changed()
      },
      () => {
        // Once the game is running only QUIC carries commands. Losing a lobby ping must
        // never kick a connected player out of StarCraft.
        if (!this.playing && !this.closed)
          this.close(
            rejected
              ? 'That name is taken. Choose another.'
              : 'Could not reach the host. Check that the lobby is open and Windows allows private network access.',
          )
      },
    )
    this.deps.changed()
  }

  race(value: RaceChar) {
    if (this.active || !validRace(value) || !this.map) return
    this.self.race = value
    if (this.host) {
      this.requestedReady = false
      send(this.host, { type: 'race', value })
    } else this.broadcast()
  }

  ready() {
    if (!this.host || !this.map || this.active || !this.seats[this.local]?.loaded) return
    this.requestedReady = !this.requestedReady
    this.status = this.requestedReady
      ? 'Waiting for the host to start'
      : 'Choose your race and ready up'
    send(this.host, { type: 'ready', value: this.requestedReady })
    this.deps.changed()
  }

  async start() {
    if (!this.canStart()) return
    this.status = 'Starting local match…'
    this.relay = launchRelay(
      this.deps.executable,
      this.bind,
      [this.key, ...this.guests.map(g => g.key)],
      () => this.close('The local relay stopped.'),
    )
    this.deps.changed()
    const { tokens, cert, port } = await this.relay.info
    if (this.closed) return
    const launch = { gameId: randomUUID(), seed: randomInt(1, 2 ** 31), port, cert }
    this.guests.forEach((g, i) =>
      send(g.socket, { type: 'start', ...launch, token: tokens[i + 1] }),
    )
    this.launch({ ...launch, token: tokens[0] })
  }

  private launch(data: Launch) {
    this.gameId = data.gameId
    this.timer = setTimeout(() => this.close('Players did not finish loading in time.'), 120000)
    launchGame(
      this.deps.manager,
      this.map!,
      this.classic,
      this.seats,
      this.local,
      this.key,
      this.bind,
      data,
    )
  }

  private gameStatus = ({ id, state }: ReportedGameStatus) => {
    if (id !== this.gameId) return
    if (state === 'error')
      return this.close(
        'Could not start the match. Check your StarCraft installation and LAN connection.',
      )
    if (state === 'playing') {
      this.playing = true
      clearTimeout(this.timer)
    }
    if (this.playing) this.status = 'Match in progress'
    else
      this.status =
        state === 'awaitingPlayers' ? 'Waiting for other players…' : 'Launching StarCraft…'
    this.deps.changed()
  }

  private gameEnded = (id: string) => {
    if (id !== this.gameId) return
    this.finished = true
    if (!this.host && this.playing && this.guests.length) {
      this.status = 'Hosting remaining players. Keep Unspire open.'
      this.deps.changed()
    } else this.close()
  }

  close(reason = '') {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.timer)
    const { manager } = this.deps
    manager.off('gameStatus', this.gameStatus)
    manager.off('gameProcessEnded', this.gameEnded)
    if (this.gameId && !this.finished) manager.clearGameConfig(this.gameId)
    this.host?.terminate()
    for (const server of this.servers) server.close()
    this.relay?.stop()
    this.deps.ended(reason)
  }
}
