import { TFunction } from 'i18next'
import { GameType } from '../../common/games/game-type'
import { MapData, tilesetToName } from '../../common/maps'

type MapStats = Pick<MapData, 'width' | 'height' | 'slots' | 'umsSlots' | 'tileset'>

export function mapPlayerSlots(data: MapStats, gameType: GameType) {
  return gameType === GameType.UseMapSettings ? data.umsSlots : data.slots
}

export function formatMapStats(
  data: MapStats,
  gameType: GameType,
  t: TFunction,
  { includeTileset = false } = {},
) {
  const players = t('lobbies.createLobby.mapPlayerCount', {
    defaultValue: '{{count}} players',
    defaultValue_one: '{{count}} player',
    count: mapPlayerSlots(data, gameType),
  })
  const dimensions = `${data.width}×${data.height}`
  return includeTileset
    ? `${players} · ${tilesetToName(data.tileset, t)} · ${dimensions}`
    : `${players} · ${dimensions}`
}
