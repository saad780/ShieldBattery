import * as React from 'react'
import { useMemo, useState } from 'react'
import styled from 'styled-components'
import { UnspireUpdatePhase } from '../../../common/unspire-update'
import { Card } from '../../material/card'
import { CheckBox } from '../../material/check-box'
import { TextField } from '../../material/text-field'
import { BodyLarge } from '../../styles/typography'
import { UpdateDialog, UpdateOverlayErrorBoundary } from '../update-overlay'
import { UpdateProgress } from '../updater-state'

const SettingsCard = styled(Card)`
  max-width: 400px;
`

function ThrowsOnRender(): React.ReactNode {
  throw new Error('Intentional error to test UpdateOverlayErrorBoundary')
}

function phaseOf(options: {
  hasDownloadError: boolean
  installing: boolean
  downloading: boolean
}): UnspireUpdatePhase {
  if (options.hasDownloadError) return 'error'
  if (options.installing) return 'installing'
  return options.downloading ? 'downloading' : 'available'
}

export function UpdateDialogTest() {
  const [downloading, setDownloading] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [hasDownloadError, setHasDownloadError] = useState(false)
  const [required, setRequired] = useState(false)
  const [inGame, setInGame] = useState(false)
  const [throwError, setThrowError] = useState(false)

  const [progressKnown, setProgressKnown] = useState(false)
  const [totalBytes, setTotalBytes] = useState(String(1_727_829_134))
  const [bytesTransferred, setBytesTransferred] = useState(String(1_345_678))
  const [bytesPerSecond, setBytesPerSecond] = useState(String(15_678))

  const progress = useMemo<UpdateProgress | undefined>(
    () =>
      progressKnown
        ? {
            totalBytes: Number(totalBytes),
            bytesTransferred: Number(bytesTransferred),
            bytesPerSecond: Number(bytesPerSecond),
          }
        : undefined,
    [progressKnown, totalBytes, bytesTransferred, bytesPerSecond],
  )

  return (
    <div>
      <SettingsCard>
        <BodyLarge>Settings</BodyLarge>
        <CheckBox
          label='Downloading'
          checked={downloading}
          onChange={() => setDownloading(!downloading)}
        />
        <CheckBox
          label='Installing'
          checked={installing}
          onChange={() => setInstalling(!installing)}
        />
        <CheckBox
          label='Has download error'
          checked={hasDownloadError}
          onChange={() => setHasDownloadError(!hasDownloadError)}
        />
        <CheckBox label='Required' checked={required} onChange={() => setRequired(!required)} />
        <CheckBox label='In game' checked={inGame} onChange={() => setInGame(!inGame)} />
        <CheckBox
          label='Throw error (tests error boundary)'
          checked={throwError}
          onChange={() => setThrowError(!throwError)}
        />

        <CheckBox
          label='Progress known'
          checked={progressKnown}
          onChange={() => setProgressKnown(!progressKnown)}
        />
        <TextField
          floatingLabel={true}
          label='Total bytes'
          value={totalBytes}
          type='number'
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTotalBytes(e.target.value)}
        />
        <TextField
          floatingLabel={true}
          label='Bytes trasnferred'
          value={bytesTransferred}
          type='number'
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBytesTransferred(e.target.value)}
        />
        <TextField
          floatingLabel={true}
          label='Bytes per second'
          value={bytesPerSecond}
          type='number'
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setBytesPerSecond(e.target.value)}
        />
      </SettingsCard>

      {/*
        The boundary's error state is permanent once tripped, so remount it when the throw toggle
        changes to let the test reset back to the normal dialog.
      */}
      <UpdateOverlayErrorBoundary key={String(throwError)}>
        {throwError ? <ThrowsOnRender /> : undefined}
        <UpdateDialog
          phase={phaseOf({ hasDownloadError, installing, downloading })}
          version='12.9.1'
          required={required}
          inGame={inGame}
          progress={progress}
          onLater={() => {}}
          onUpdate={() => {}}
        />
      </UpdateOverlayErrorBoundary>
    </div>
  )
}
