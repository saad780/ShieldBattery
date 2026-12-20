import { AnimatePresence, Transition, Variants } from 'motion/react'
import * as m from 'motion/react-m'
import prettyBytes from 'pretty-bytes'
import * as React from 'react'
import { useEffect, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import styled from 'styled-components'
import { TypedIpcRenderer } from '../../common/ipc'
import { UnspireUpdateState } from '../../common/unspire-update'
import { FocusTrap } from '../dom/focus-trap'
import { KeyListenerBoundary } from '../keyboard/key-listener'
import logger from '../logging/logger'
import { FilledButton, TextButton } from '../material/button'
import { Dialog } from '../material/dialog'
import { Portal } from '../material/portal'
import { zIndexDialogScrim } from '../material/zindex'
import { makeServerUrl } from '../network/server-url'
import { LoadingDotsArea } from '../progress/dots'
import { BodyLarge, BodyMedium, TitleLarge } from '../styles/typography'
import { closeUpdatePrompt, UpdateProgress, useUpdateState } from './updater-state'

const ipcRenderer = new TypedIpcRenderer()

const ErrorFallbackCard = styled.div`
  position: fixed;
  top: 25%;
  left: 50%;
  transform: translateX(-50%);
  max-width: 480px;
  padding: 24px;

  display: flex;
  flex-direction: column;
  gap: 16px;

  background: var(--theme-container-high);
  border-radius: 8px;
  /* Matches the update dialog itself, which needs to display over everything else in the app */
  z-index: 99999;

  a,
  a:visited {
    color: var(--theme-amber);
  }
`

interface UpdateErrorFallbackState {
  translationError?: Error
}

/**
 * Renders the update-failure fallback, trying translated contents first and falling back to
 * static English if the translation machinery itself throws (this is a last-resort surface, so it
 * must not assume any other part of the app works).
 */
class UpdateErrorFallback extends React.Component<object, UpdateErrorFallbackState> {
  override state: UpdateErrorFallbackState = {}

  static getDerivedStateFromError(error: Error) {
    return { translationError: error }
  }

  override render() {
    return this.state.translationError ? (
      <ErrorFallbackCard>
        <TitleLarge>Error while updating</TitleLarge>
        <BodyLarge>
          Something went wrong while updating. Please visit{' '}
          <a href={makeServerUrl('/')} target='_blank' rel='noopener noreferrer'>
            our website
          </a>{' '}
          to download the latest version.
        </BodyLarge>
      </ErrorFallbackCard>
    ) : (
      <TranslatedUpdateErrorFallback />
    )
  }
}

function TranslatedUpdateErrorFallback() {
  const { t } = useTranslation()

  return (
    <ErrorFallbackCard>
      <TitleLarge>{t('clientUpdate.errorBoundary.title', 'Error while updating')}</TitleLarge>
      <BodyLarge>
        <Trans t={t} i18nKey='clientUpdate.errorBoundary.contents'>
          Something went wrong while updating. Please visit{' '}
          <a href={makeServerUrl('/')} target='_blank' rel='noopener noreferrer'>
            our website
          </a>{' '}
          to download the latest version.
        </Trans>
      </BodyLarge>
    </ErrorFallbackCard>
  )
}

interface UpdateOverlayErrorBoundaryState {
  error?: Error
}

/**
 * Error boundary around the auto-update UI. The update overlay renders outside the app's root
 * error boundary (it must display over everything, even a crashed app), so without this a crash
 * inside it would take down the whole tree with only a "report it to us" message — while the one
 * thing a user with a broken updater actually needs is a link to download the latest version
 * manually.
 */
export class UpdateOverlayErrorBoundary extends React.Component<
  { children: React.ReactNode },
  UpdateOverlayErrorBoundaryState
> {
  override state: UpdateOverlayErrorBoundaryState = {}

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  override componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    logger.error(`Error in update overlay: ${String(error.stack ?? error)}`)
    logger.error(`React stack:\n${errorInfo.componentStack}`)
  }

  override render() {
    return this.state.error ? <UpdateErrorFallback /> : this.props.children
  }
}

const Scrim = styled(m.div)`
  position: fixed;
  left: 0;
  top: var(--sb-system-bar-height, 0px);
  right: 0;
  bottom: 0;

  background: var(--theme-dialog-scrim);
  z-index: ${zIndexDialogScrim};

  -webkit-app-region: no-drag;
`

const scrimVariants: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 0.84 },
}

const scrimTransition: Transition = {
  type: 'spring',
  duration: 0.3,
  bounce: 0,
}

export function UpdateOverlay() {
  const state = useUpdateState()
  const open = state.promptOpen && state.phase !== 'none'
  const [focusableElem, setFocusableElem] = useState<HTMLSpanElement | null>(null)

  useEffect(() => {
    if (open) {
      focusableElem?.focus()
    }
  }, [open, focusableElem])

  return (
    <AnimatePresence>
      {open && (
        <Portal open={true}>
          <Scrim
            variants={scrimVariants}
            initial='hidden'
            animate='visible'
            exit='hidden'
            transition={scrimTransition}
            onClick={closeUpdatePrompt}
          />

          {/* The prompt is modal while open, so keys must not reach page-level handlers beneath */}
          <KeyListenerBoundary>
            <FocusTrap focusableElem={focusableElem}>
              <span ref={setFocusableElem} tabIndex={-1}>
                <UpdateDialog
                  {...state}
                  onLater={closeUpdatePrompt}
                  onUpdate={() => ipcRenderer.send('updaterQuitAndInstall')}
                />
              </span>
            </FocusTrap>
          </KeyListenerBoundary>
        </Portal>
      )}
    </AnimatePresence>
  )
}

const StyledDialog = styled(Dialog)`
  max-width: 480px;
  z-index: 99999;
`

const Content = styled.div`
  display: flex;
  flex-direction: column;
  gap: 24px;
`

const Note = styled(BodyMedium)`
  color: var(--theme-on-surface-variant);
`

export interface UpdateDialogProps extends Omit<UnspireUpdateState, 'progress'> {
  progress?: Readonly<UpdateProgress>
  onLater: () => void
  onUpdate: () => void
}

/**
 * The update prompt: what the update is, and the choice to install it now or later. Rendered by
 * `UpdateOverlay`, and exposed for the dev pages.
 */
export function UpdateDialog({
  phase,
  version,
  required,
  progress,
  inGame,
  onLater,
  onUpdate,
}: UpdateDialogProps) {
  const { t } = useTranslation()
  const busy = phase === 'downloading' || phase === 'installing'

  let title: string
  let content: React.ReactNode
  if (phase === 'error') {
    title = t('clientUpdate.prompt.errorTitle', "The update didn't download")
    content = (
      <BodyLarge>
        {t(
          'clientUpdate.prompt.errorBody',
          "Unspire {{version}} couldn't be downloaded. Check your connection and try again.",
          { version },
        )}
      </BodyLarge>
    )
  } else if (phase === 'downloading') {
    title = t('clientUpdate.prompt.downloadingTitle', 'Updating Unspire')
    content = (
      <Content>
        <BodyLarge>
          {t('clientUpdate.prompt.downloading', 'Downloading Unspire {{version}}…', { version })}
        </BodyLarge>
        {progress ? <UpdateProgressUi progress={progress} /> : <LoadingDotsArea />}
      </Content>
    )
  } else if (phase === 'installing') {
    title = t('clientUpdate.prompt.downloadingTitle', 'Updating Unspire')
    content = (
      <BodyLarge>
        {t(
          'clientUpdate.prompt.installing',
          'Installing Unspire {{version}}. Unspire will open again in a moment.',
          { version },
        )}
      </BodyLarge>
    )
  } else {
    title = required
      ? t('clientUpdate.prompt.requiredTitle', 'Update required')
      : t('clientUpdate.prompt.availableTitle', 'Update available')
    content = (
      <Content>
        <BodyLarge>
          {t(
            'clientUpdate.prompt.available',
            'Unspire {{version}} is ready to install. Unspire closes for a moment, then opens ' +
              'again on the new version, connected to this server.',
            { version },
          )}
        </BodyLarge>
        {required ? (
          <Note>
            {t(
              'clientUpdate.prompt.required',
              'This server needs the new version before you can keep playing.',
            )}
          </Note>
        ) : null}
        {inGame ? (
          <Note>{t('clientUpdate.prompt.inGame', 'Finish your game first, then update.')}</Note>
        ) : null}
      </Content>
    )
  }

  const buttons: React.ReactNode[] = []
  if (!required && phase !== 'installing') {
    buttons.push(
      <TextButton
        key='later'
        label={
          phase === 'downloading'
            ? t('clientUpdate.prompt.hide', 'Hide')
            : t('clientUpdate.prompt.later', 'Later')
        }
        onClick={onLater}
      />,
    )
  }
  if (phase !== 'downloading' && phase !== 'installing') {
    buttons.push(
      <FilledButton
        key='update'
        label={
          phase === 'error'
            ? t('clientUpdate.prompt.retry', 'Try again')
            : t('clientUpdate.prompt.updateNow', 'Update now')
        }
        disabled={busy || inGame}
        onClick={onUpdate}
      />,
    )
  }

  return (
    <StyledDialog
      title={title}
      showCloseButton={false}
      onCancel={required ? undefined : onLater}
      buttons={buttons}
      testName='update-prompt'>
      {content}
    </StyledDialog>
  )
}

const ProgressBar = styled.div`
  position: relative;
  width: 100%;
  height: 8px;
  overflow: hidden;

  background-color: var(--theme-container-highest);
  border-radius: 4px;
`

const FilledProgressBar = styled.div<{ $filledScale: number }>`
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background-color: var(--theme-amber);
  transform: ${props => `scaleX(${props.$filledScale})`};
  transform-origin: 0% 50%;
  transition: transform 80ms linear;
  will-change: transform;
`

const ProgressContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  text-align: center;
`

function UpdateProgressUi({ progress }: { progress: Readonly<UpdateProgress> }) {
  const { t } = useTranslation()
  const { totalBytes, bytesTransferred, bytesPerSecond } = progress

  const prettyTotalBytes = prettyBytes(totalBytes)
  const prettyBytesTransferred = prettyBytes(bytesTransferred)
  const prettyBytesPerSecond = prettyBytes(bytesPerSecond)

  return (
    <ProgressContainer>
      <ProgressBar>
        <FilledProgressBar $filledScale={totalBytes > 0 ? bytesTransferred / totalBytes : 0} />
      </ProgressBar>
      <BodyMedium>
        <Trans t={t} i18nKey='clientUpdate.overlay.progress'>
          {{ transferred: prettyBytesTransferred }} / {{ total: prettyTotalBytes }} at{' '}
          {{ perSecond: prettyBytesPerSecond }}/s
        </Trans>
      </BodyMedium>
    </ProgressContainer>
  )
}
