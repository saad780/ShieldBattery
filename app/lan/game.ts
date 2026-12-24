import { CASUAL, CLASSIC, permissions } from '../../common/games/enhancements'
import type { GameLaunchConfig } from '../../common/games/game-launch-config'
import { GameType } from '../../common/games/game-type'
import { SlotType } from '../../common/lobbies/slot'
import { makeSbMapId, MapVisibility } from '../../common/maps'
import type { RaceChar } from '../../common/races'
import { makeSbUserId } from '../../common/users/sb-user-id'
import type { ActiveGameManager } from '../game/active-game-manager'
import { validName } from './discovery'
import type { LanMap } from './map'

export interface Seat {
  name: string
  race: RaceChar
  loaded: boolean
  ready: boolean
}
export interface Launch {
  gameId: string
  seed: number
  port: number
  cert: string
  token: string
}

export function validRace(value: unknown): value is RaceChar {
  return value === 'p' || value === 't' || value === 'z' || value === 'r'
}

export function validSeats(value: unknown, max: number): value is Seat[] {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= max &&
    value.every(
      p =>
        p &&
        validName(p.name) &&
        validRace(p.race) &&
        typeof p.loaded === 'boolean' &&
        typeof p.ready === 'boolean' &&
        (!p.ready || p.loaded),
    ) &&
    new Set(value.map(p => p.name.toLowerCase())).size === value.length
  )
}

export function validLaunch(value: Launch) {
  return (
    typeof value.gameId === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value.gameId) &&
    Number.isInteger(value.seed) &&
    value.seed > 0 &&
    value.seed < 2 ** 31 &&
    Number.isInteger(value.port) &&
    value.port >= 1024 &&
    value.port <= 65535 &&
    [value.token, value.cert].every(
      v => typeof v === 'string' && /^[a-zA-Z0-9+/]{100,1800}={0,2}$/.test(v),
    )
  )
}

// Build every launch locally. A host can never supply paths, command lines, server URLs,
// replay options or arbitrary settings to the joining game process.
export function launchGame(
  manager: ActiveGameManager,
  map: LanMap,
  classic: boolean,
  players: Seat[],
  me: number,
  key: string,
  address: string,
  launch: Launch,
) {
  const { gameId, seed, port, cert, token } = launch
  const users = players.map(({ name }, i) => ({ id: makeSbUserId(i + 1), name, created: 0 }))
  const slots = players.map(({ race }, i) => ({
    id: String(i + 1),
    userId: users[i].id,
    race,
    teamId: 0,
    type: SlotType.Human,
    typeId: 6,
  }))
  const { name, format, hash, width, height, tileset, slots: capacity } = map
  const config: GameLaunchConfig = {
    localUser: users[me],
    blockedUsers: [],
    language: 'en',
    serverConfig: { serverUrl: 'http://127.0.0.1:9' },
    setup: {
      gameId,
      seed,
      name: 'LAN ' + name,
      gameType: GameType.Melee,
      gameSubType: 0,
      slots,
      host: slots[0],
      users,
      turnRate: 24,
      useNetcodeV2: true,
      enhancements: classic ? CLASSIC : CASUAL & ~(permissions.recovery | permissions.rejoin),
      map: {
        id: makeSbMapId(gameId),
        name,
        hash,
        description: '',
        uploadedBy: users[0].id,
        uploadDate: Date.now(),
        visibility: MapVisibility.Unlisted,
        imageVersion: 1,
        mapData: {
          format,
          tileset,
          originalName: name,
          originalDescription: '',
          slots: capacity,
          umsSlots: capacity,
          umsForces: [],
          width,
          height,
          isEud: false,
          parserVersion: 1,
        },
      },
    },
  }
  if (manager.setGameConfig(config) !== gameId) throw new Error('Could not launch StarCraft.')
  manager.setNetcodeV2Setup(gameId, {
    token,
    clientPubkey: key,
    initialBufferTurns: 1,
    homeRelay: { relayId: 1, addrs: [address + ':' + port], serverName: 'localhost', cert },
    roster: users.map(({ id }, slot) => ({ slot, userId: id, homeRelayId: 1 })),
  })
}
