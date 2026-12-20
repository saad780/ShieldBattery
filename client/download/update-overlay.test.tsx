import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import i18next from 'i18next'
import { LazyMotion } from 'motion/react'
import { initReactI18next } from 'react-i18next'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { TypedIpcRenderer } from '../../common/ipc'
import { NO_UNSPIRE_UPDATE, UnspireUpdateState } from '../../common/unspire-update'
import { KeyListenerBoundary, useKeyListener } from '../keyboard/key-listener'
import { domMax } from '../motion-features'
import { UpdateIndicator } from './update-indicator'
import { UpdateOverlay } from './update-overlay'
import { changeUpdateState, receiveUpdateState } from './updater-state'

beforeAll(async () => {
  await i18next
    .use(initReactI18next)
    .init({ lng: 'en', resources: {}, interpolation: { escapeValue: false } })
})

afterEach(async () => {
  vi.restoreAllMocks()
  await act(async () => {
    changeUpdateState(draft => {
      Object.assign(draft, NO_UNSPIRE_UPDATE)
      draft.version = undefined
      draft.progress = undefined
      draft.promptOpen = false
      draft.promptedVersion = undefined
    })
  })
})

function KeysBeneath({ onKeyDown }: { onKeyDown: (event: KeyboardEvent) => boolean }) {
  useKeyListener({ onKeyDown })
  return null
}

function renderOverlay(onKeyDown: (event: KeyboardEvent) => boolean = () => false) {
  render(
    <KeyListenerBoundary>
      <LazyMotion features={domMax}>
        <KeysBeneath onKeyDown={onKeyDown} />
        <UpdateIndicator />
        <UpdateOverlay />
      </LazyMotion>
    </KeyListenerBoundary>,
  )
}

async function receive(state: Partial<UnspireUpdateState>) {
  await act(async () => {
    receiveUpdateState({ ...NO_UNSPIRE_UPDATE, ...state })
  })
}

const available = { phase: 'available', version: '12.9.1' } as const

describe('UpdateOverlay', () => {
  test('shows nothing, and leaves keys to the page, when there is no update', async () => {
    const keysBeneath = vi.fn(() => true)
    renderOverlay(keysBeneath)
    await act(async () => {})

    fireEvent.keyDown(document, { key: 'Enter', code: 'Enter' })

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByTestId('update-indicator')).toBeNull()
    expect(keysBeneath).toHaveBeenCalledTimes(1)
  })

  test('prompts when a new version is found, and keeps keys from the page while open', async () => {
    const keysBeneath = vi.fn(() => true)
    renderOverlay(keysBeneath)
    await receive(available)

    expect(await screen.findByText('Update available')).toBeDefined()
    expect(screen.getByText(/Unspire 12\.9\.1 is ready to install/)).toBeDefined()
    fireEvent.keyDown(document, { key: 'Enter', code: 'Enter' })
    expect(keysBeneath).not.toHaveBeenCalled()
  })

  test('Later puts the update off, and the indicator brings the prompt back', async () => {
    renderOverlay()
    await receive(available)
    fireEvent.click(await screen.findByText('Later'))
    // The prompt animates out.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    // Checking again finds the same version: it doesn't ask again by itself.
    await receive(available)
    await act(async () => {})
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByTestId('update-indicator'))
    expect(await screen.findByText('Update available')).toBeDefined()
  })

  test('Update now asks the app to install the update', async () => {
    const send = vi.spyOn(TypedIpcRenderer.prototype, 'send').mockImplementation(() => {})
    renderOverlay()
    await receive(available)
    fireEvent.click(await screen.findByText('Update now'))

    expect(send).toHaveBeenCalledWith('updaterQuitAndInstall')
  })

  test('a required update offers no way to put it off', async () => {
    renderOverlay()
    await receive({ ...available, required: true })

    expect(await screen.findByText('Update required')).toBeDefined()
    expect(screen.queryByText('Later')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape', keyCode: 27 })
    await act(async () => {})
    expect(screen.getByRole('dialog')).toBeDefined()
  })

  test('updating waits for a game to end', async () => {
    const send = vi.spyOn(TypedIpcRenderer.prototype, 'send').mockImplementation(() => {})
    renderOverlay()
    await receive({ ...available, inGame: true })

    expect(await screen.findByText('Finish your game first, then update.')).toBeDefined()
    fireEvent.click(screen.getByText('Update now'))
    expect(send).not.toHaveBeenCalledWith('updaterQuitAndInstall')
  })

  test('shows download progress, and asks again if the download fails', async () => {
    renderOverlay()
    await receive(available)
    fireEvent.click(await screen.findByText('Later'))
    await receive({
      ...available,
      phase: 'downloading',
      progress: { bytesTransferred: 50, totalBytes: 100, bytesPerSecond: 10 },
    })
    fireEvent.click(screen.getByTestId('update-indicator'))
    expect(await screen.findByText('Downloading Unspire 12.9.1…')).toBeDefined()
    fireEvent.click(screen.getByText('Hide'))
    await act(async () => {})

    await receive({ ...available, phase: 'error' })
    expect(await screen.findByText("The update didn't download")).toBeDefined()
    expect(screen.getByText('Try again')).toBeDefined()
  })
})
