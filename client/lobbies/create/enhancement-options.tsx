import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import styled from 'styled-components'
import {
  CASUAL,
  CLASSIC,
  Enhancement,
  permissions,
  presetName,
  selectionLimit,
  toggle,
  validEnhancements,
  withLimit,
} from '../../../common/games/enhancements'
import { TextButton } from '../../material/button'
import { CheckBox } from '../../material/check-box'
import { bodyMedium, titleSmall } from '../../styles/typography'

const Panel = styled.div`
  ${bodyMedium};
  display: grid;
  gap: 10px;
  padding: 16px;
  background: var(--theme-container-low);
  border-radius: 12px;
  & > header {
    ${titleSmall};
  }
  & > label {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  & input[type='range'] {
    min-width: 60px;
    flex: 1;
    accent-color: var(--theme-primary);
  }
`
const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
`
const STORAGE_KEY = 'rallyroom-preset-v1'
function readPreset() {
  const value = Number(localStorage.getItem(STORAGE_KEY))
  return validEnhancements(value) ? value : undefined
}
export function EnhancementOptions({
  value,
  disabled,
  onChange,
}: {
  value: number
  disabled?: boolean
  onChange: (next: number) => void
}) {
  const { t } = useTranslation()
  const [saved, setSaved] = useState(readPreset)
  const labels: Record<Enhancement, string> = {
    zoom: t('rallyroom.wheelZoom', 'Mouse wheel zoom (up to 2×)'),
    buildings: t('rallyroom.buildings', 'Multiple building selection'),
    groups: t('rallyroom.groups', 'Expanded control groups'),
    army: t('rallyroom.army', 'Select all army'),
    idle: t('rallyroom.workerCounts', 'Show worker counts and cycle idle workers'),
    cycle: t('rallyroom.cycle', 'Cycle unit types with Tab'),
    production: t('rallyroom.production', 'Distribute training and upgrades across buildings'),
    autoMine: t('rallyroom.autoMine', 'Auto-mine at resource rally points'),
    recovery: t('rallyroom.recovery', 'Resume from replay'),
    rejoin: t('rallyroom.rejoin', 'Wait for disconnected players'),
  }
  return (
    <Panel>
      <header>
        {t('rallyroom.controls', 'Gameplay enhancements')} · {presetName(value)}
      </header>
      <Actions>
        <TextButton
          type='button'
          disabled={disabled}
          label={t('rallyroom.all', 'Enable all')}
          onClick={() => onChange(CASUAL)}
        />
        <TextButton
          type='button'
          disabled={disabled}
          label={t('rallyroom.none', 'Disable all')}
          onClick={() => onChange(CLASSIC)}
        />
      </Actions>
      <CheckBox
        name='rr-limit'
        label={t('rallyroom.expanded', 'Expanded unit selection')}
        disabled={disabled}
        checked={selectionLimit(value) > 12}
        onChange={() => onChange(withLimit(value, selectionLimit(value) > 12 ? 12 : 48))}
      />
      <label>
        {t('rallyroom.limit', 'Selection limit')}{' '}
        <input
          type='range'
          min={12}
          max={48}
          value={selectionLimit(value)}
          disabled={disabled}
          onChange={e => onChange(withLimit(value, e.target.valueAsNumber))}
        />
        <output>{selectionLimit(value)}</output>
      </label>
      {(Object.keys(labels) as Enhancement[]).map(key => (
        <CheckBox
          key={key}
          name={'rr-' + key}
          label={labels[key]}
          disabled={disabled || (key === 'production' && !(value & permissions.buildings))}
          checked={!!(value & permissions[key])}
          onChange={() => onChange(toggle(value, key))}
        />
      ))}
      <Actions>
        <TextButton
          type='button'
          disabled={disabled}
          label={t('rallyroom.restore', 'Restore defaults')}
          onClick={() => onChange(CASUAL)}
        />
        <TextButton
          type='button'
          disabled={disabled || saved === value}
          label={t('rallyroom.save', 'Save preset')}
          onClick={() => {
            localStorage.setItem(STORAGE_KEY, String(value))
            setSaved(value)
          }}
        />
        {saved !== undefined && (
          <TextButton
            type='button'
            disabled={disabled || value === saved}
            label={t('rallyroom.load', 'Load preset')}
            onClick={() => onChange(saved)}
          />
        )}
      </Actions>
    </Panel>
  )
}
