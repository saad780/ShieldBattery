import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { MapExtension, Tileset } from '../../common/maps'
import type { MapStore } from '../game/map-store'

export const MAX_BYTES = 16 * 1024 * 1024

export interface LanMap {
  format: MapExtension
  hash: string
  name: string
  width: number
  height: number
  slots: number
  tileset: Tileset
}

export function mapHash(bytes: Buffer, format: MapExtension) {
  return createHash('sha256').update(format).update(bytes).digest('hex')
}

export async function readLocalMap(file: string) {
  const stats = await stat(file)
  if (!stats.isFile() || !stats.size || stats.size > MAX_BYTES)
    throw new Error('Choose a melee map up to 16 MB.')
  return readFile(file)
}

export async function prepareMap(
  store: MapStore,
  bytes: Buffer,
  format: MapExtension,
  expected?: string,
): Promise<LanMap> {
  if (!bytes.length || bytes.length > MAX_BYTES || (format !== 'scm' && format !== 'scx'))
    throw new Error('Invalid map.')
  const hash = mapHash(bytes, format)
  if (expected !== undefined && hash !== expected)
    throw new Error('Map verification failed. Rejoin to retry.')
  const info = await new Promise<Omit<LanMap, 'format' | 'hash'>>((resolve, reject) => {
    const worker = new Worker(path.join(__dirname, 'lan-map.js'), {
      workerData: bytes,
      resourceLimits: { maxOldGenerationSizeMb: 128 },
    })
    const fail = () => reject(new Error('Choose a standard melee map with at least two starts.'))
    const timer = setTimeout(() => {
      fail()
      worker.terminate().catch(() => {})
    }, 10000)
    worker.once('message', value => {
      if (value) resolve(value)
      else fail()
      worker.terminate().catch(() => {})
    })
    worker.once('error', fail)
    worker.once('exit', () => {
      clearTimeout(timer)
      fail()
    })
  })
  const file = store.getPath(hash, format)
  if ((await cachedMap(store, hash, format)) === undefined) {
    await mkdir(path.dirname(file), { recursive: true })
    const tmp = file + '.' + randomUUID()
    try {
      await writeFile(tmp, bytes, { flag: 'wx' })
      await rename(tmp, file)
    } finally {
      await unlink(tmp).catch(() => {})
    }
  }
  return { ...info, format, hash }
}

export async function cachedMap(store: MapStore, hash: string, format: MapExtension) {
  if (!/^[a-f0-9]{64}$/.test(hash) || (format !== 'scm' && format !== 'scx')) return undefined
  const bytes = await readLocalMap(store.getPath(hash, format)).catch(() => undefined)
  return bytes && mapHash(bytes, format) === hash ? bytes : undefined
}
