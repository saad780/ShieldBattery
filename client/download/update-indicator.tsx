import { useTranslation } from 'react-i18next'
import styled, { css, keyframes } from 'styled-components'
import { MaterialIcon } from '../icons/material/material-icon'
import { Tooltip } from '../material/tooltip'
import { SystemBarIconButton } from '../system-bar/system-bar-icon-button'
import { openUpdatePrompt, useUpdateState } from './updater-state'

const IndicatorButton = styled(SystemBarIconButton)<{ $error: boolean }>`
  width: 32px;
  color: ${props => (props.$error ? 'var(--theme-error)' : 'var(--theme-amber)')};
`

const Glyph = styled.span`
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
`

const pulse = keyframes`
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.8); }
`

const Dot = styled.span<{ $error: boolean }>`
  position: absolute;
  top: -1px;
  right: -2px;
  width: 6px;
  height: 6px;

  background-color: ${props => (props.$error ? 'var(--theme-error)' : 'var(--theme-amber)')};
  border-radius: 50%;
  box-shadow: 0 0 0 2px var(--theme-container-lowest, #0e0b17);

  ${props =>
    props.$error
      ? ''
      : css`
          animation: ${pulse} 2.4s ease-in-out infinite;
        `}
`

const Track = styled.span`
  position: absolute;
  left: 1px;
  right: 1px;
  bottom: -4px;
  height: 2px;
  overflow: hidden;

  background-color: var(--theme-container-highest);
  border-radius: 1px;
`

const Fill = styled.span<{ $scale: number }>`
  position: absolute;
  inset: 0;
  background-color: var(--theme-amber);
  transform: scaleX(${props => props.$scale});
  transform-origin: 0% 50%;
  transition: transform 200ms linear;
`

/**
 * A small mark in the system bar while an Unspire update is waiting, downloading or failed to
 * download. Clicking it opens the update prompt again.
 */
export function UpdateIndicator() {
  const { t } = useTranslation()
  const { phase, version, progress } = useUpdateState()
  if (phase === 'none') {
    return null
  }

  const error = phase === 'error'
  const busy = phase === 'downloading' || phase === 'installing'
  let label: string
  switch (phase) {
    case 'downloading':
      label = t('clientUpdate.indicator.downloading', 'Downloading Unspire {{version}}…', {
        version,
      })
      break
    case 'installing':
      label = t('clientUpdate.indicator.installing', 'Installing Unspire {{version}}…', {
        version,
      })
      break
    case 'error':
      label = t('clientUpdate.indicator.error', "Unspire {{version}} didn't download", { version })
      break
    default:
      label = t('clientUpdate.indicator.available', 'Unspire {{version}} is available', {
        version,
      })
  }
  const scale =
    progress && progress.totalBytes > 0 ? progress.bytesTransferred / progress.totalBytes : 0

  return (
    <Tooltip text={label} position='bottom' tabIndex={-1}>
      <IndicatorButton
        ariaLabel={label}
        testName='update-indicator'
        $error={error}
        icon={
          <Glyph>
            <MaterialIcon icon={error ? 'error' : 'download'} size={18} />
            {busy ? (
              <Track>
                <Fill $scale={phase === 'installing' ? 1 : scale} />
              </Track>
            ) : (
              <Dot $error={error} />
            )}
          </Glyph>
        }
        onClick={openUpdatePrompt}
      />
    </Tooltip>
  )
}
