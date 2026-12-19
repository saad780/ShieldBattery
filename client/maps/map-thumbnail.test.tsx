import { fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { beforeAll, expect, test, vi } from 'vitest'
import { GameType } from '../../common/games/game-type'
import { makeSbMapId, Tileset } from '../../common/maps'
import { KeyListenerBoundary } from '../keyboard/key-listener'
import { formatMapStats } from './map-stats'
import { MapThumbnail } from './map-thumbnail'

beforeAll(async () => {
  await i18next.use(initReactI18next).init({ lng: 'en', resources: {} })
})

const map = {
  id: makeSbMapId('test-map'),
  name: 'Test Valley',
  mapData: { slots: 4, umsSlots: 1, width: 128, height: 96, tileset: Tileset.Badlands },
}

test('the map caption displays capacity and dimensions and selects the map when clicked', () => {
  const onClick = vi.fn()
  render(
    <KeyListenerBoundary>
      <MapThumbnail
        map={map}
        showInfoLayer={true}
        mapStats={formatMapStats(map.mapData, GameType.Melee, i18next.t)}
        onClick={onClick}
      />
    </KeyListenerBoundary>,
  )

  const caption = screen.getByRole('button', { name: 'Test Valley 4 players · 128×96' })
  fireEvent.click(caption)
  expect(onClick).toHaveBeenCalledTimes(1)
})

test('Use map settings shows scenario slots in both the picker and selected map', () => {
  expect(formatMapStats(map.mapData, GameType.UseMapSettings, i18next.t)).toBe('1 player · 128×96')
  expect(
    formatMapStats(map.mapData, GameType.UseMapSettings, i18next.t, { includeTileset: true }),
  ).toBe('1 player · Badlands · 128×96')
})
