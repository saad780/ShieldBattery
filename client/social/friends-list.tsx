import * as React from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Virtuoso } from 'react-virtuoso'
import styled, { css } from 'styled-components'
import { getErrorStack } from '../../common/errors'
import { FriendActivityStatus, UserRelationshipJson } from '../../common/users/relationships'
import { SbUserId } from '../../common/users/sb-user-id'
import { useSelfUser } from '../auth/auth-utils'
import { ConnectedAvatar } from '../avatars/avatar'
import { openDialog } from '../dialogs/action-creators'
import { DialogType } from '../dialogs/dialog-type'
import { useObservedDimensions } from '../dom/dimension-hooks'
import { MaterialIcon } from '../icons/material/material-icon'
import { LoadErrorRow } from '../lists/load-error-row'
import logger from '../logging/logger'
import { IconButton } from '../material/button'
import { ScrollDivider, useScrollIndicatorState } from '../material/scroll-indicator'
import { TabItem, Tabs } from '../material/tabs'
import { useNavigationTracker } from '../navigation/navigation-tracker'
import { LoadingDotsArea } from '../progress/dots'
import { useAppDispatch, useAppSelector } from '../redux-hooks'
import { openSettings } from '../settings/action-creators'
import { UserSettingsPage } from '../settings/settings-page'
import { DURATION_LONG } from '../snackbars/snackbar-durations'
import { useSnackbarController } from '../snackbars/snackbar-overlay'
import { styledWithAttrs } from '../styles/styled-with-attrs'
import { bodyLarge, labelMedium, singleLine, titleLarge, titleSmall } from '../styles/typography'
import { LiveLabel } from '../twitch/live-indicators'
import { useLiveUserIds } from '../twitch/live-state'
import { ConnectedUserContextMenu } from '../users/user-context-menu'
import { areUserEntriesEqual, useUserEntriesSelector } from '../users/user-entries'
import { useUserOverlays } from '../users/user-overlays'
import { ConnectedUserProfileOverlay } from '../users/user-profile-overlay'
import {
  acceptFriendRequest,
  declineFriendRequest,
  getRelationshipsIfNeeded,
  removeFriendRequest,
} from './action-creators'
import { FriendActivityStatusLine, NameBlock, NameLine } from './friend-activity-status'
import { JoinFriendLobbyIconButton } from './join-friend-lobby-button'
import { userRelationshipErrorToString } from './relationship-errors'

const FadedFriendsIcon = styledWithAttrs(MaterialIcon, { icon: 'group' })`
  color: var(--theme-on-surface-variant);
`

const FadedFriendAddIcon = styledWithAttrs(MaterialIcon, { icon: 'group_add' })`
  color: var(--theme-on-surface-variant);
`

const FadedFriendSettingsIcon = styledWithAttrs(MaterialIcon, { icon: 'manage_accounts' })`
  color: var(--theme-on-surface-variant);
`

/**
 * Loads the current user's relationships whenever the client (re)connects and they aren't loaded
 * yet. A failure is recorded in `relationships.loadError`, which the lists built from them show with
 * a `RelationshipsLoadErrorRow`.
 */
export function useRelationshipsLoader() {
  const dispatch = useAppDispatch()
  const userId = useAppSelector(s => s.auth.self?.user.id)
  const isConnected = useAppSelector(s => s.network.isConnected)

  useEffect(() => {
    if (!isConnected) return () => {}

    const controller = new AbortController()
    dispatch(
      getRelationshipsIfNeeded({
        signal: controller.signal,
        onSuccess: () => {},
        onError: err => {
          logger.error(`Error loading relationships: ${getErrorStack(err)}`)
        },
      }),
    )

    return () => {
      controller.abort()
    }
  }, [dispatch, isConnected, userId])
}

const LoadErrorContainer = styled.div`
  padding: 16px 8px;
`

/**
 * Stands in for a list of relationships while `relationships.loadError` is set, offering to make the
 * request again.
 */
export function RelationshipsLoadErrorRow({
  message,
  className,
}: {
  message: string
  className?: string
}) {
  const dispatch = useAppDispatch()
  const [isRetrying, setIsRetrying] = useState(false)

  return (
    <LoadErrorContainer className={className}>
      {isRetrying ? (
        <LoadingDotsArea />
      ) : (
        <LoadErrorRow
          message={message}
          onRetry={() => {
            dispatch(
              getRelationshipsIfNeeded({
                onStart: () => setIsRetrying(true),
                onSuccess: () => setIsRetrying(false),
                onError: err => {
                  setIsRetrying(false)
                  logger.error(`Error loading relationships: ${getErrorStack(err)}`)
                },
              }),
            )
          }}
        />
      )}
    </LoadErrorContainer>
  )
}

/**
 * The tabs atop the friends list. Only the list itself is ever shown; the others open the add-friend
 * dialog and the social settings.
 */
enum FriendsListTab {
  List = 'List',
  AddFriend = 'AddFriend',
  Settings = 'Settings',
}

const FriendsListHeader = styled.div`
  position: relative;
  flex-shrink: 0;
  padding: 8px 16px 4px;
`

const FriendsListTabsContainer = styled.div`
  max-width: 212px;
  margin: 0 auto;
  padding-bottom: 16px;
`

const TitleText = styled.div`
  ${titleLarge};
  color: var(--theme-on-surface);
`

const FriendsListContent = styled.div`
  flex-grow: 1;
`

export function FriendsList() {
  const { t } = useTranslation()
  const { onNavigation } = useNavigationTracker()

  useRelationshipsLoader()
  const dispatch = useAppDispatch()
  const loadError = useAppSelector(s => s.relationships.loadError)

  // NOTE(tec27): We grab the height of the content container here so we can increase the viewport
  // of Virtuoso. Virtuoso uses getBoundingClientRect() to retrieve viewport dimensions (and cannot
  // be customized for viewports), which causes problems if the virtualized list is in a container
  // that has its dimensions animated via CSS transforms (e.g. popovers). Potentially we end up
  // rendering double the necessary items this way, but that tradeoff is better than not rendering
  // enough items to actually fill up the viewport
  const [dimensionRef, contentRect] = useObservedDimensions()

  const [isAtTop, _isAtBottom, topElem, bottomElem] = useScrollIndicatorState()

  let listContent: React.ReactNode
  if (loadError) {
    listContent = (
      <RelationshipsLoadErrorRow
        message={t('social.friendsList.loadFailed', "Couldn't load your friends list")}
      />
    )
  } else {
    listContent = <VirtualizedFriendsList height={contentRect?.height ?? 0} />
  }

  return (
    <>
      <FriendsListHeader>
        <FriendsListTabsContainer>
          <Tabs
            activeTab={FriendsListTab.List}
            onChange={tab => {
              if (tab === FriendsListTab.AddFriend) {
                dispatch(openDialog({ type: DialogType.AddFriend }))
              } else if (tab === FriendsListTab.Settings) {
                dispatch(openSettings(UserSettingsPage.Social))
                onNavigation()
              }
            }}>
            <TabItem
              text={<FadedFriendsIcon />}
              title={t('social.friendsList.tabs.friendsList', 'Friends list')}
              value={FriendsListTab.List}
            />
            <TabItem
              text={<FadedFriendAddIcon />}
              title={t('social.friendsList.tabs.addFriends', 'Add friends')}
              value={FriendsListTab.AddFriend}
            />
            <TabItem
              text={<FadedFriendSettingsIcon />}
              title={t('social.friendsList.tabs.socialSettings', 'Social settings')}
              value={FriendsListTab.Settings}
            />
          </Tabs>
        </FriendsListTabsContainer>
        <TitleText>{t('social.friendsList.title.friends', 'Friends')}</TitleText>
        <ScrollDivider $show={!isAtTop} $showAt='bottom' />
      </FriendsListHeader>
      <FriendsListContent ref={dimensionRef}>
        {topElem}
        {listContent}
        {bottomElem}
      </FriendsListContent>
    </>
  )
}

const EmptyList = styled.div`
  ${bodyLarge};
  padding: 32px 16px 48px;

  color: var(--theme-on-surface-variant);
  text-align: center;
`

const ListOverline = styled.div<{ $firstOverline?: boolean }>`
  ${labelMedium};
  ${singleLine};
  margin: 0 8px;
  padding: ${props => (props.$firstOverline ? '4px' : '20px')} 8px 0;

  color: var(--theme-on-surface-variant);
  line-height: 36px;
`

const VertPadding = styled.div<{ context?: unknown }>`
  width: 100%;
  height: 8px;
`

enum FriendsListRowType {
  Header,
  Request,
  Online,
  Offline,
}

interface HeaderData {
  type: FriendsListRowType.Header
  label: string
  count: number
}

interface RequestData {
  type: FriendsListRowType.Request
  userId: SbUserId
  relationship: UserRelationshipJson
}

interface OnlineData {
  type: FriendsListRowType.Online
  userId: SbUserId
  isLive: boolean
}

interface OfflineData {
  type: FriendsListRowType.Offline
  userId: SbUserId
  isLive: boolean
}

type FriendsListRowData = HeaderData | RequestData | OnlineData | OfflineData

/**
 * Identifies a row by what it holds rather than by where it sits, so that entries keep their
 * component state (an open profile overlay, say) when the list reorders around them.
 */
function computeFriendsRowKey(_index: number, row: FriendsListRowData): React.Key {
  switch (row.type) {
    case FriendsListRowType.Header:
      return `header:${row.label}`
    case FriendsListRowType.Request:
      return `request:${row.userId}`
    default:
      return `user:${row.userId}`
  }
}

/**
 * The friends list: requests waiting on the user's answer first, then friends (online, then
 * offline), then the requests the user sent that are still waiting on the other side.
 */
function VirtualizedFriendsList({ height }: { height: number }) {
  const { t } = useTranslation()
  const friends = useAppSelector(s => s.relationships.friends)
  const incomingRequests = useAppSelector(s => s.relationships.incomingRequests)
  const outgoingRequests = useAppSelector(s => s.relationships.outgoingRequests)
  const friendActivityStatus = useAppSelector(s => s.relationships.friendActivityStatus)
  const sortedFriendUserEntries = useAppSelector(
    useUserEntriesSelector(friends),
    areUserEntriesEqual,
  )
  const sortedIncomingUserEntries = useAppSelector(
    useUserEntriesSelector(incomingRequests),
    areUserEntriesEqual,
  )
  const sortedOutgoingUserEntries = useAppSelector(
    useUserEntriesSelector(outgoingRequests),
    areUserEntriesEqual,
  )
  const liveUserIds = useLiveUserIds()

  const rowData = useMemo((): ReadonlyArray<FriendsListRowData> => {
    let result: FriendsListRowData[] = []

    if (sortedIncomingUserEntries.length > 0) {
      result.push({
        type: FriendsListRowType.Header,
        label: t('social.friendsList.header.friendRequests', 'Friend requests'),
        count: sortedIncomingUserEntries.length,
      })
      result = result.concat(
        sortedIncomingUserEntries.map(([userId]) => ({
          type: FriendsListRowType.Request,
          userId,
          relationship: incomingRequests.get(userId)!,
        })),
      )
    }

    if (sortedFriendUserEntries.length > 0) {
      // Every status other than Offline (including the in-activity ones) belongs in the online
      // group.
      const online: SbUserId[] = []
      const offline: SbUserId[] = []
      for (const [id] of sortedFriendUserEntries) {
        const status = friendActivityStatus.get(id) ?? FriendActivityStatus.Offline
        ;(status === FriendActivityStatus.Offline ? offline : online).push(id)
      }

      // Surface live friends first within each group (Array.sort is stable, so the existing name
      // order is preserved among equally-live friends).
      const liveFirst = (ids: SbUserId[]) =>
        ids.sort((a, b) => (liveUserIds.has(b) ? 1 : 0) - (liveUserIds.has(a) ? 1 : 0))

      const onlineFriends = liveFirst(online)
      result.push({
        type: FriendsListRowType.Header,
        label: t('social.friendsList.header.online', 'Online'),
        count: onlineFriends.length,
      })
      result = result.concat(
        onlineFriends.map(userId => ({
          type: FriendsListRowType.Online,
          userId,
          isLive: liveUserIds.has(userId),
        })),
      )

      const offlineFriends = liveFirst(offline)
      if (offlineFriends.length > 0) {
        result.push({
          type: FriendsListRowType.Header,
          label: t('social.friendsList.header.offline', 'Offline'),
          count: offlineFriends.length,
        })
        result = result.concat(
          offlineFriends.map(userId => ({
            type: FriendsListRowType.Offline,
            userId,
            isLive: liveUserIds.has(userId),
          })),
        )
      }
    }

    if (sortedOutgoingUserEntries.length > 0) {
      result.push({
        type: FriendsListRowType.Header,
        label: t('social.friendsList.header.sentRequests', 'Sent requests'),
        count: sortedOutgoingUserEntries.length,
      })
      result = result.concat(
        sortedOutgoingUserEntries.map(([userId]) => ({
          type: FriendsListRowType.Request,
          userId,
          relationship: outgoingRequests.get(userId)!,
        })),
      )
    }

    return result
  }, [
    friendActivityStatus,
    incomingRequests,
    liveUserIds,
    outgoingRequests,
    sortedFriendUserEntries,
    sortedIncomingUserEntries,
    sortedOutgoingUserEntries,
    t,
  ])

  const renderRow = useCallback((index: number, row: FriendsListRowData) => {
    switch (row.type) {
      case FriendsListRowType.Header:
        return (
          <ListOverline $firstOverline={index === 0}>
            {row.label} ({row.count})
          </ListOverline>
        )
      case FriendsListRowType.Request:
        return (
          <FriendEntry
            userId={row.userId}
            actions={<FriendRequestActions userId={row.userId} relationship={row.relationship} />}
          />
        )
      default:
        return (
          <FriendEntry
            userId={row.userId}
            faded={row.type === FriendsListRowType.Offline}
            isLive={row.isLive}
          />
        )
    }
  }, [])

  return rowData.length === 0 ? (
    <EmptyList>
      {t(
        'social.friendsList.empty',
        'No friends yet. Use the Add friends button above to send someone a request.',
      )}
    </EmptyList>
  ) : (
    <Virtuoso
      components={{ Footer: VertPadding }}
      computeItemKey={computeFriendsRowKey}
      data={rowData}
      itemContent={renderRow}
      increaseViewportBy={height}
    />
  )
}

/**
 * The answers to a pending friend request: remove one the user sent, or decline or accept one sent
 * to them.
 */
function FriendRequestActions({
  userId,
  relationship,
}: {
  userId: SbUserId
  relationship: UserRelationshipJson
}) {
  const { t } = useTranslation()
  const dispatch = useAppDispatch()
  const snackbarController = useSnackbarController()
  const selfUser = useSelfUser()!

  const reportError = (err: Error, prefix: string) => {
    snackbarController.showSnackbar(userRelationshipErrorToString(err, prefix, t), DURATION_LONG)
  }

  if (relationship.fromId === selfUser.id) {
    return (
      <IconButton
        icon={<MaterialIcon icon='close' />}
        title={t('common.actions.remove', 'Remove')}
        onClick={() => {
          dispatch(
            removeFriendRequest(userId, {
              onSuccess: () => {},
              onError: err =>
                reportError(
                  err,
                  t(
                    'social.errors.friendsList.errorRemovingFriendRequest',
                    'Error removing friend request',
                  ),
                ),
            }),
          )
        }}
      />
    )
  }

  return (
    <>
      <IconButton
        icon={<MaterialIcon icon='close' />}
        title={t('common.actions.decline', 'Decline')}
        onClick={() => {
          dispatch(
            declineFriendRequest(userId, {
              onSuccess: () => {},
              onError: err =>
                reportError(
                  err,
                  t(
                    'social.errors.friendsList.errorDecliningFriendRequest',
                    'Error declining friend request',
                  ),
                ),
            }),
          )
        }}
      />
      <IconButton
        icon={<MaterialIcon icon='check' />}
        title={t('common.actions.accept', 'Accept')}
        onClick={() => {
          dispatch(
            acceptFriendRequest(userId, {
              onSuccess: () => {},
              onError: err =>
                reportError(
                  err,
                  t(
                    'social.errors.friendsList.errorAcceptingFriendRequest',
                    'Error accepting friend request',
                  ),
                ),
            }),
          )
        }}
      />
    </>
  )
}

const AvatarContainer = styled.div`
  position: relative;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  margin: 2px 16px 2px 0;
`

const StyledAvatar = styled(ConnectedAvatar)`
  width: 32px;
  height: 32px;

  display: inline-block;
`

const EntryLiveLabel = styled(LiveLabel)`
  flex-shrink: 0;
  margin-left: 8px;
`
const LoadingName = styled.div`
  width: 64px;
  height: 20px;
  margin: 8px 0;
  display: inline-block;

  background-color: rgb(from var(--theme-on-surface-variant) r g b / 0.7);
  border-radius: 4px;
`

const fadedCss = css`
  color: var(--theme-on-surface-variant);
  ${StyledAvatar}, ${LoadingName} {
    opacity: var(--theme-disabled-opacity);
  }
`

const FriendEntryActions = styled.div`
  display: flex;
  align-items: center;
`

const FriendEntryRoot = styled.div<{ $isOverlayOpen?: boolean; $faded?: boolean }>`
  ${titleSmall};
  height: 44px;
  margin: 0 8px;
  padding: 4px 8px;

  display: flex;
  align-items: center;

  border-radius: 4px;
  line-height: 36px;

  &:hover {
    cursor: pointer;
    background-color: rgb(from var(--theme-on-surface) r g b / 0.08);
  }

  ${props => {
    if (props.$isOverlayOpen) {
      return 'background-color: rgb(from var(--theme-on-surface) r g b / 0.08);'
    }
    return ''
  }}

  ${props => {
    if (props.$faded) {
      return fadedCss
    }
    return ''
  }}

  ${FriendEntryActions} {
    opacity: 0;
  }

  &:hover ${FriendEntryActions} {
    opacity: 1;
  }
`

function FriendEntry({
  userId,
  faded = false,
  isLive = false,
  style,
  actions,
}: {
  userId: SbUserId
  faded?: boolean
  isLive?: boolean
  style?: React.CSSProperties
  actions?: React.ReactNode
}) {
  const { t } = useTranslation()
  const { onNavigation } = useNavigationTracker()
  const user = useAppSelector(s => s.users.byId.get(userId))

  const { profileOverlayProps, contextMenuProps, onClick, onContextMenu, isOverlayOpen } =
    useUserOverlays({
      userId,
      profileAnchorX: 'left',
      profileAnchorY: 'top',
      profileOriginX: 'right',
      profileOriginY: 'top',
      profileOffsetX: -4,
    })

  return (
    <div style={style}>
      <ConnectedUserProfileOverlay {...profileOverlayProps} />
      <ConnectedUserContextMenu {...contextMenuProps} />

      <FriendEntryRoot
        key='entry'
        $faded={faded}
        $isOverlayOpen={isOverlayOpen}
        onClick={onClick}
        onContextMenu={onContextMenu}>
        <AvatarContainer>
          <StyledAvatar userId={userId} showAvailability={true} showOffline={true} />
        </AvatarContainer>
        {user ? (
          <NameBlock>
            <NameLine>{user.name}</NameLine>
            <FriendActivityStatusLine userId={userId} />
          </NameBlock>
        ) : (
          <LoadingName aria-label={t('social.friendsList.loadingUsername', 'Username loading…')} />
        )}
        {isLive ? <EntryLiveLabel /> : null}
        <JoinFriendLobbyIconButton userId={userId} onJoin={onNavigation} />
        {actions ? <FriendEntryActions>{actions}</FriendEntryActions> : null}
      </FriendEntryRoot>
    </div>
  )
}
