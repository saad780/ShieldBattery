import { Draft, Immutable, produce } from 'immer'
import { useEffect, useState } from 'react'
import { NO_UNSPIRE_UPDATE, UnspireUpdateState } from '../../common/unspire-update'

export type { UnspireUpdateProgress as UpdateProgress } from '../../common/unspire-update'

// NOTE(tec27): We avoid using normal Redux stuff for this because we want it to be detached from
// the main store, and to have the UI render outside of the normal path of components. By doing so,
// we make updates more resilient to application errors (e.g. in the past we've seen that API
// changes might break a reducer and therefore break the UI, if our updater depends on normal
// reducer state then the only recourse is to re-download the client from our website).

export interface UpdateState extends UnspireUpdateState {
  /** Whether the update prompt is open. It opens by itself once for each version found. */
  promptOpen: boolean
  /** The version the prompt last opened for by itself. */
  promptedVersion?: string
}

export type UpdateStateChangeHandler = (state: Immutable<UpdateState>) => void

const changeHandlers = new Set<UpdateStateChangeHandler>()
let currentState: Immutable<UpdateState> = { ...NO_UNSPIRE_UPDATE, promptOpen: false }

export function addChangeHandler(handler: UpdateStateChangeHandler) {
  changeHandlers.add(handler)
  queueMicrotask(() => {
    if (changeHandlers.has(handler)) {
      handler(currentState)
    }
  })
}

export function removeChangeHandler(handler: UpdateStateChangeHandler) {
  changeHandlers.delete(handler)
}

export function changeUpdateState(changeFn: (draft: Draft<UpdateState>) => void) {
  currentState = produce(currentState, changeFn)
  queueMicrotask(() => {
    for (const handler of changeHandlers) {
      handler(currentState)
    }
  })
}

export function getUpdateState(): Immutable<UpdateState> {
  return currentState
}

/**
 * Takes in where the update stands, as the app's updater reports it. The prompt opens by itself the
 * first time a version is found and when its download fails, and stays open while a required update
 * is pending.
 */
export function receiveUpdateState(state: UnspireUpdateState) {
  changeUpdateState(draft => {
    const failedNow = state.phase === 'error' && draft.phase !== 'error'
    draft.phase = state.phase
    draft.version = state.version
    draft.required = state.required
    draft.progress = state.progress
    draft.inGame = state.inGame
    if (state.phase === 'none') {
      draft.promptOpen = false
    } else if (state.version && state.version !== draft.promptedVersion) {
      draft.promptOpen = true
      draft.promptedVersion = state.version
    } else if (state.required || failedNow) {
      draft.promptOpen = true
    }
  })
}

/** Opens the update prompt, if there is an update. */
export function openUpdatePrompt() {
  changeUpdateState(draft => {
    if (draft.phase !== 'none') draft.promptOpen = true
  })
}

/** Puts the update off, unless it's required. */
export function closeUpdatePrompt() {
  changeUpdateState(draft => {
    if (!draft.required) draft.promptOpen = false
  })
}

/** Where the update stands, kept current. */
export function useUpdateState(): Immutable<UpdateState> {
  const [state, setState] = useState(getUpdateState)
  useEffect(() => {
    addChangeHandler(setState)
    return () => {
      removeChangeHandler(setState)
    }
  }, [])
  return state
}
