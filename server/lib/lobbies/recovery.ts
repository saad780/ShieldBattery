import { GameConfig, GameSource } from '../../../common/games/configuration'
import { permissions } from '../../../common/games/enhancements'
import { GameRecord } from '../../../common/games/games'

/** Reject substitutions, reordered seats and different simulation settings before starting a load. */
export function matchesOriginalGame(
  source: Pick<GameRecord, 'mapId' | 'config'>,
  mapId: string,
  current: GameConfig,
) {
  const original = source.config
  if (original.gameSource !== GameSource.Lobby || current.gameSource !== GameSource.Lobby)
    return false
  const a = original.gameSourceExtra
  const b = current.gameSourceExtra
  return (
    source.mapId === mapId &&
    original.seed !== undefined &&
    !!((a?.enhancements ?? 0) & permissions.recovery) &&
    !!((b?.enhancements ?? 0) & permissions.recovery) &&
    a?.host === b?.host &&
    !original.observers?.length &&
    !current.observers?.length &&
    !!a?.useLegacyLimits === !!b?.useLegacyLimits &&
    !!a?.starcraftCompatibleReplays === !!b?.starcraftCompatibleReplays &&
    original.gameType === current.gameType &&
    original.gameSubType === current.gameSubType &&
    !!original.lockedAlliances === !!current.lockedAlliances &&
    original.teams.length === current.teams.length &&
    original.teams.every(
      (team, i) =>
        team.length === current.teams[i].length &&
        team.every((player, j) => {
          const slot = current.teams[i][j]
          return (
            player.isComputer === slot.isComputer &&
            player.id === slot.id &&
            player.race === slot.race
          )
        }),
    )
  )
}
