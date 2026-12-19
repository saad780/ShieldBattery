import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { legacyUserDataPath, migrateLegacyUserData } from './legacy-user-data'

describe('legacyUserDataPath', () => {
  test('maps each Unspire user data folder to its RallyRoom sibling', () => {
    expect(legacyUserDataPath('/appdata/Unspire')).toBe(path.join('/appdata', 'RallyRoom'))
    expect(legacyUserDataPath('/appdata/Unspire-Local')).toBe(
      path.join('/appdata', 'RallyRoom-Local'),
    )
  })

  test('has no predecessor for other folders', () => {
    expect(legacyUserDataPath('/appdata/ShieldBattery')).toBeUndefined()
    expect(legacyUserDataPath('/appdata/RallyRoom-Local')).toBeUndefined()
  })
})

describe('migrateLegacyUserData', () => {
  let root: string
  let legacy: string
  let target: string

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'unspire-user-data-'))
    legacy = path.join(root, 'RallyRoom-Local')
    target = path.join(root, 'Unspire-Local')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  test('moves the RallyRoom folder into place', () => {
    mkdirSync(path.join(legacy, 'logs'), { recursive: true })
    writeFileSync(path.join(legacy, 'servers.json'), '["192.0.2.5"]')

    expect(migrateLegacyUserData(target)).toBe(legacy)
    expect(readFileSync(path.join(target, 'servers.json'), 'utf8')).toBe('["192.0.2.5"]')
    expect(existsSync(path.join(target, 'logs'))).toBe(true)
    expect(existsSync(legacy)).toBe(false)
  })

  test('moves the RallyRoom data into a folder Chromium has already made', () => {
    mkdirSync(path.join(legacy, 'Local Storage'), { recursive: true })
    mkdirSync(path.join(legacy, 'GPUCache'))
    writeFileSync(path.join(legacy, 'GPUCache', 'data_0'), 'old cache')
    writeFileSync(path.join(legacy, 'servers.json'), '["192.0.2.5"]')
    writeFileSync(path.join(legacy, 'settings-1.json'), '{}')
    mkdirSync(path.join(target, 'GPUCache'), { recursive: true })
    writeFileSync(path.join(target, 'GPUCache', 'data_0'), 'new cache')

    expect(migrateLegacyUserData(target)).toBe(legacy)
    expect(readFileSync(path.join(target, 'servers.json'), 'utf8')).toBe('["192.0.2.5"]')
    expect(existsSync(path.join(target, 'settings-1.json'))).toBe(true)
    expect(existsSync(path.join(target, 'Local Storage'))).toBe(true)
    expect(readFileSync(path.join(target, 'GPUCache', 'data_0'), 'utf8')).toBe('new cache')
    expect(existsSync(legacy)).toBe(false)
  })

  test('leaves an existing Unspire folder alone', () => {
    mkdirSync(legacy)
    writeFileSync(path.join(legacy, 'servers.json'), 'old')
    mkdirSync(target)
    writeFileSync(path.join(target, 'servers.json'), 'new')

    expect(migrateLegacyUserData(target)).toBeUndefined()
    expect(readFileSync(path.join(target, 'servers.json'), 'utf8')).toBe('new')
    expect(readFileSync(path.join(legacy, 'servers.json'), 'utf8')).toBe('old')
  })

  test('does nothing without a RallyRoom folder', () => {
    expect(migrateLegacyUserData(target)).toBeUndefined()
    expect(existsSync(target)).toBe(false)
  })
})
