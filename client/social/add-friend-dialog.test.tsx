import { act, fireEvent, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { LazyMotion } from 'motion/react'
import { initReactI18next } from 'react-i18next'
import { Provider as ReduxProvider } from 'react-redux'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { UserRelationshipKind } from '../../common/users/relationships'
import { makeSbUserId } from '../../common/users/sb-user-id'
import createStore from '../create-store'
import { KeyListenerBoundary } from '../keyboard/key-listener'
import { domMax } from '../motion-features'
import { AddFriendDialog } from './add-friend-dialog'

const fetchJson = vi.hoisted(() => vi.fn())
vi.mock('../network/fetch', async importOriginal => ({
  ...(await importOriginal<typeof import('../network/fetch')>()),
  fetchJson,
}))

vi.hoisted(() => {
  globalThis.requestAnimationFrame = () => 0
  globalThis.cancelAnimationFrame = () => {}
})

beforeAll(async () => {
  await i18next
    .use(initReactI18next)
    .init({ lng: 'en', resources: {}, interpolation: { escapeValue: false } })
})

const SELF = { id: makeSbUserId(1), name: 'Host' }
const FRIEND = { id: makeSbUserId(2), name: 'Buddy' }
const ASKER = { id: makeSbUserId(3), name: 'Asker' }
const SENT = { id: makeSbUserId(4), name: 'Waiting' }
const STRANGER = { id: makeSbUserId(5), name: 'Newcomer' }

function relationship(fromId: number, toId: number, kind: UserRelationshipKind) {
  return { fromId: makeSbUserId(fromId), toId: makeSbUserId(toId), kind, createdAt: 0 }
}

function renderDialog() {
  const store = createStore()
  store.dispatch({
    type: '@auth/loadCurrentSession',
    payload: { user: { ...SELF, email: '', emailVerified: true }, permissions: {} },
  } as any)
  store.dispatch({
    type: '@users/loadUsers',
    payload: [SELF, FRIEND, ASKER, SENT, STRANGER],
  } as any)
  store.dispatch({
    type: '@users/getRelationships',
    payload: {
      summary: {
        friends: [relationship(1, 2, UserRelationshipKind.Friend)],
        blocks: [],
        incomingRequests: [relationship(3, 1, UserRelationshipKind.FriendRequest)],
        outgoingRequests: [relationship(1, 4, UserRelationshipKind.FriendRequest)],
      },
      users: [],
    },
    system: { monotonicTime: 0 },
  } as any)

  const close = vi.fn()
  const onCancel = vi.fn()
  render(
    <ReduxProvider store={store}>
      <KeyListenerBoundary>
        <LazyMotion features={domMax}>
          <AddFriendDialog close={close} onCancel={onCancel} />
        </LazyMotion>
      </KeyListenerBoundary>
    </ReduxProvider>,
  )
  return { close, onCancel }
}

async function submitName(name: string) {
  const input = screen.getByLabelText('Player name')
  fireEvent.change(input, { target: { value: name } })
  await act(async () => {
    fireEvent.click(screen.getByText('Send request'))
  })
}

describe('client/social/add-friend-dialog', () => {
  beforeEach(() => {
    fetchJson.mockReset()
    // Name searches answer with nothing, so the typed name is looked up exactly.
    fetchJson.mockImplementation(async (url: string) =>
      url.includes('users/search') ? { users: [] } : undefined,
    )
  })

  test('sends a friend request to the named player and closes', async () => {
    const { close } = renderDialog()
    await submitName('newcomer')

    expect(fetchJson).toHaveBeenCalledWith(
      expect.stringMatching(/users\/5\/relationships\/friend-requests$/),
      expect.objectContaining({ method: 'POST' }),
    )
    expect(close).toHaveBeenCalled()
  })

  test("accepts a player's own request instead of sending one back", async () => {
    const { close } = renderDialog()
    await submitName('Asker')

    expect(fetchJson).toHaveBeenCalledWith(
      expect.stringMatching(/users\/1\/relationships\/friends\/3$/),
      expect.objectContaining({ method: 'POST' }),
    )
    expect(close).toHaveBeenCalled()
  })

  test('points out a player who is already a friend or already asked', async () => {
    const { close } = renderDialog()
    await submitName('Buddy')
    expect(screen.getByText("You're already friends with Buddy.")).toBeTruthy()

    await submitName('Waiting')
    expect(screen.getByText('You already sent Waiting a friend request.')).toBeTruthy()

    expect(fetchJson).not.toHaveBeenCalledWith(
      expect.stringContaining('relationships'),
      expect.anything(),
    )
    expect(close).not.toHaveBeenCalled()
  })

  test("says so when no player has the name, and doesn't close", async () => {
    const { FetchError } = await import('../network/fetch-errors')
    fetchJson.mockImplementation(async (url: string) => {
      if (url.includes('users/search')) {
        return { users: [] }
      }
      throw new FetchError(
        new Response(null, { status: 404 }),
        JSON.stringify({ code: 'notFound' }),
      )
    })
    const { close } = renderDialog()
    await submitName('Nobody')

    expect(screen.getByText('No such player')).toBeTruthy()
    expect(close).not.toHaveBeenCalled()
  })
})
