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
  test('changing rules clears readiness and removing building support disables production', () => {
    expect(changesGameSettings(['enhancements'])).toBe(true)
    const noBuildings = toggle(CASUAL, 'buildings')
    expect(noBuildings & permissions.production).toBe(0)
    expect(toggle(noBuildings, 'production')).toBe(CASUAL)
    expect(toggle(CLASSIC, 'rejoin') & permissions.recovery).toBe(0)
  })
})
