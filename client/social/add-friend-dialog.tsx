import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import styled from 'styled-components'
import { SbUser } from '../../common/users/sb-user'
import { CommonDialogProps } from '../dialogs/common-dialog-props'
import { TextButton } from '../material/button'
import { Dialog } from '../material/dialog'
import { useAppDispatch, useAppSelector } from '../redux-hooks'
import { DURATION_SHORT } from '../snackbars/snackbar-durations'
import { useSnackbarController } from '../snackbars/snackbar-overlay'
import { bodyMedium } from '../styles/typography'
import { UsernameField, UsernameFieldHandle } from '../users/username-field'
import { acceptFriendRequest, sendFriendRequest } from './action-creators'
import { userRelationshipErrorToString } from './relationship-errors'

const Explainer = styled.div`
  ${bodyMedium};
  margin-bottom: 16px;

  color: var(--theme-on-surface-variant);
`

/**
 * Asks for a player's name and sends them a friend request. Someone who has already asked to be
 * friends is accepted instead, and a name that's already a friend or already asked is pointed out
 * rather than sent again.
 */
export function AddFriendDialog({ onCancel, close }: CommonDialogProps) {
  const { t } = useTranslation()
  const dispatch = useAppDispatch()
  const snackbarController = useSnackbarController()
  const selfId = useAppSelector(s => s.auth.self?.user.id)
  const friends = useAppSelector(s => s.relationships.friends)
  const incomingRequests = useAppSelector(s => s.relationships.incomingRequests)
  const outgoingRequests = useAppSelector(s => s.relationships.outgoingRequests)
  const fieldRef = useRef<UsernameFieldHandle>(null)
  const abortRef = useRef<AbortController>(undefined)
  const [sending, setSending] = useState(false)
  const [errorText, setErrorText] = useState<string>()

  useEffect(() => {
    return () => abortRef.current?.abort()
  }, [])

  // A dismissed dialog stays mounted through its exit animation, so a request still in flight is
  // dropped right away rather than reporting back into a dialog that's going away.
  const handleCancel = () => {
    abortRef.current?.abort()
    onCancel()
  }

  const onPick = (user: SbUser) => {
    if (sending) {
      return
    }
    if (user.id === selfId) {
      setErrorText(t('social.addFriend.self', "That's you. Enter a friend's name."))
      return
    }
    if (friends.has(user.id)) {
      setErrorText(
        t('social.addFriend.alreadyFriends', {
          defaultValue: "You're already friends with {{name}}.",
          name: user.name,
        }),
      )
      return
    }
    if (outgoingRequests.has(user.id)) {
      setErrorText(
        t('social.addFriend.alreadyRequested', {
          defaultValue: 'You already sent {{name}} a friend request.',
          name: user.name,
        }),
      )
      return
    }

    const accepting = incomingRequests.has(user.id)
    abortRef.current?.abort()
    const abortController = new AbortController()
    abortRef.current = abortController
    setSending(true)
    setErrorText(undefined)

    const spec = {
      signal: abortController.signal,
      onSuccess: () => {
        close()
        snackbarController.showSnackbar(
          accepting
            ? t('social.addFriend.nowFriends', {
                defaultValue: "You're now friends with {{name}}.",
                name: user.name,
              })
            : t('social.addFriend.requestSent', {
                defaultValue: 'Friend request sent to {{name}}.',
                name: user.name,
              }),
          DURATION_SHORT,
        )
      },
      onError: (err: Error) => {
        setSending(false)
        setErrorText(
          userRelationshipErrorToString(
            err,
            accepting
              ? t(
                  'social.errors.friendsList.errorAcceptingFriendRequest',
                  'Error accepting friend request',
                )
              : t('social.addFriend.sendFailed', "Couldn't send the friend request"),
            t,
          ),
        )
      },
    }
    dispatch(accepting ? acceptFriendRequest(user.id, spec) : sendFriendRequest(user.id, spec))
  }

  const buttons = [
    <TextButton label={t('common.actions.cancel', 'Cancel')} key='cancel' onClick={handleCancel} />,
    <TextButton
      label={t('social.addFriend.submit', 'Send request')}
      key='submit'
      onClick={() => fieldRef.current?.submit()}
      disabled={sending}
      testName='add-friend-submit-button'
    />,
  ]

  return (
    <Dialog
      title={t('social.addFriend.title', 'Add a friend')}
      buttons={buttons}
      onCancel={handleCancel}
      testName='add-friend-dialog'>
      <Explainer>
        {t(
          'social.addFriend.explainer',
          "Enter a player's name. They'll show up in your friends list once they accept.",
        )}
      </Explainer>
      <UsernameField
        label={t('social.addFriend.nameLabel', 'Player name')}
        onPick={onPick}
        excludeSelf={true}
        autoFocus={true}
        keepNameOnPick={true}
        errorText={errorText}
        disabled={sending}
        submitRef={fieldRef}
      />
    </Dialog>
  )
}
