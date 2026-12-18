import { describe, expect, test } from 'vitest'
import { GameSource, LobbyGameConfig } from '../../../common/games/configuration'
import { CASUAL, CLASSIC } from '../../../common/games/enhancements'
import { GameType } from '../../../common/games/game-type'
import { makeSbMapId } from '../../../common/maps'
import { makeSbUserId } from '../../../common/users/sb-user-id'
import { matchesOriginalGame } from './recovery'

describe('RallyRoom recording recovery', () => {
  const original: LobbyGameConfig = {
    gameSource: GameSource.Lobby,
    gameSourceExtra: { host: makeSbUserId(7), enhancements: CASUAL },
    gameType: GameType.TopVsBottom,
    gameSubType: 2,
    seed: 345,
    teams: [
      [
        { id: makeSbUserId(7), race: 't', isComputer: false },
        { id: makeSbUserId(0), race: 'p', isComputer: true },
      ],
      [{ id: makeSbUserId(11), race: 'z', isComputer: false }],
    ],
  }
  const mapId = makeSbMapId('recorded-map')
  const source = { mapId, config: original }
  test('allows the original host and players to resume with computers', () => {
    expect(matchesOriginalGame(source, mapId, { ...original, seed: undefined })).toBe(true)
  })
  test('rejects substitute players and changes in seat order or game rules', () => {
    const impostor = structuredClone(original)
    impostor.teams[1][0].id = makeSbUserId(21)
    expect(matchesOriginalGame(source, mapId, impostor)).toBe(false)
    expect(
      matchesOriginalGame(source, mapId, { ...original, teams: [...original.teams].reverse() }),
    ).toBe(false)
    expect(matchesOriginalGame(source, mapId, { ...original, gameType: GameType.FreeForAll })).toBe(
      false,
    )
    expect(matchesOriginalGame(source, 'other-map', original)).toBe(false)
  })
  test('recovery must be enabled in both games', () => {
    const disabled = {
      ...original,
      gameSourceExtra: { ...original.gameSourceExtra, enhancements: CLASSIC },
    }
    expect(matchesOriginalGame(source, mapId, disabled)).toBe(false)
    expect(matchesOriginalGame({ mapId, config: disabled }, mapId, original)).toBe(false)
  })
})
