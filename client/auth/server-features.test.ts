import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { PRIVATE_SERVER_FEATURES } from '../../common/server-config'
import { makeSbUserId } from '../../common/users/sb-user-id'
import { ClientSessionInfo } from '../../common/users/session'
import createStore from '../create-store'
import { DialogType } from '../dialogs/dialog-type'
import { getServerFeatures, setServerConfig } from '../server-config-storage'
import { initSession, revokeSession } from './action-creators'

const config = { graphqlOrigin: 'https://example.test', publicAssetsUrl: 'https://example.test/' }
const session = {
  user: { id: makeSbUserId(1), name: 'player', emailVerified: false },
  permissions: {},
  jwt: 'test',
} as ClientSessionInfo

beforeEach(() => {
  vi.useFakeTimers()
  setServerConfig({ ...config, features: PRIVATE_SERVER_FEATURES })
})

afterEach(() => {
  vi.useRealTimers()
  setServerConfig(config)
})

test('restoring a private session leaves email unverified without prompting for a code', () => {
  const store = createStore()
  store.dispatch(initSession(session))
  expect(store.getState().auth.self?.user.emailVerified).toBe(false)
  expect(store.getState().dialog.history).toHaveLength(0)
  store.dispatch(revokeSession())
})

test('a server enabling mail restores verification independently of guest recovery', () => {
  const store = createStore()
  setServerConfig({ ...config, features: { ...PRIVATE_SERVER_FEATURES, emailDelivery: true } })
  store.dispatch(initSession(session))
  expect(store.getState().dialog.history).toMatchObject([{ type: DialogType.EmailVerification }])
  expect(getServerFeatures().accountRecovery).toBe(false)
  store.dispatch(revokeSession())
})

test('a fresh config replaces cached service availability', () => {
  setServerConfig({ ...config, features: { ...PRIVATE_SERVER_FEATURES, rankedPlay: true } })
  expect(getServerFeatures().rankedPlay).toBe(true)
  setServerConfig({ ...config, features: PRIVATE_SERVER_FEATURES })
  expect(getServerFeatures()).toEqual(PRIVATE_SERVER_FEATURES)
})
