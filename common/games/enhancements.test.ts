import { describe, expect, test } from 'vitest'
import { changesGameSettings } from '../lobbies/lobby-network'
import {
  CASUAL,
  CLASSIC,
  permissions,
  selectionLimit,
  toggle,
  validEnhancements,
  withLimit,
} from './enhancements'

describe('RallyRoom lobby permissions', () => {
  test('validates the version, dependencies and unit limit', () => {
    for (const value of [
      0,
      -1,
      1 << 17,
      CLASSIC + 0.25,
      CLASSIC | permissions.production,
      CASUAL + 1,
      NaN,
      null,
    ]) {
      expect(validEnhancements(value)).toBe(false)
    }
    expect(selectionLimit(CLASSIC)).toBe(12)
    expect(selectionLimit(CASUAL)).toBe(48)
    for (let n = 12; n <= 48; n++) {
      const value = withLimit(CASUAL, n)
      expect(validEnhancements(value)).toBe(true)
      expect(selectionLimit(value)).toBe(n)
      expect(value & 511).toBe(511)
    }
    expect(() => withLimit(CASUAL, 49)).toThrow()
  })
  test('auto-mining is independent of selection size, race and building controls', () => {
    const oldCasual = 84479
    expect(validEnhancements(oldCasual)).toBe(true)
    expect(oldCasual & permissions.autoMine).toBe(0)
    expect(toggle(oldCasual, 'autoMine')).toBe(CASUAL)
    expect(validEnhancements(oldCasual + 1)).toBe(false)
    for (const limit of [12, 24, 48]) {
      const base = withLimit(CLASSIC, limit)
      const enabled = toggle(base, 'autoMine')
      expect(validEnhancements(enabled)).toBe(true)
      expect(selectionLimit(enabled)).toBe(limit)
      expect(toggle(enabled, 'autoMine')).toBe(base)
      expect(enabled & permissions.buildings).toBe(0)
    }
  })

  test('changing rules clears readiness and removing building support disables production', () => {
    expect(changesGameSettings(['enhancements'])).toBe(true)
    const noBuildings = toggle(CASUAL, 'buildings')
    expect(noBuildings & permissions.production).toBe(0)
    expect(toggle(noBuildings, 'production')).toBe(CASUAL)
    expect(toggle(CLASSIC, 'rejoin') & permissions.recovery).toBe(0)
  })
})
