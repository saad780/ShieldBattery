import { app, Session } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { getErrorStack } from '../common/errors'
import {
  UnspireUpdatePhase,
  UnspireUpdateProgress,
  UnspireUpdateState,
} from '../common/unspire-update'
import logger from './logger'
import { installScript } from './unspire-install-script'
import { isNewerVersion, readUpdateManifest, UpdateManifest } from './unspire-update-manifest'

const FIRST_CHECK_DELAY_MS = 5_000
const CHECK_INTERVAL_MS = 30 * 60 * 1000
const PROGRESS_INTERVAL_MS = 250
/** The signed manifest is a few hundred bytes; anything much larger isn't one. */
const MAX_MANIFEST_BYTES = 64 * 1024

export interface UnspireUpdaterOptions {
  /** The origin of the server Unspire connected to, which offers updates at /updates/. */
  origin: string
  /** The session that trusts that server's certificate. */
  session: Session
  /** Whether a game is running: installing closes Unspire, so it waits for the game to end. */
  inGame: () => boolean
  /** Tells the renderer where the update stands. */
  publish: (state: UnspireUpdateState) => void
  quit: (reason: string) => void
}

/** Where updates are downloaded to, and their install script written. */
function updateDir() {
  return path.join(app.getPath('temp'), 'unspire-update')
}

/**
 * Finds, downloads and installs Unspire updates the connected server offers. An update is only
 * installed if its manifest is signed by the Unspire release key and the installer matches it.
 */
export class UnspireUpdater {
  private manifest: UpdateManifest | undefined
  private phase: UnspireUpdatePhase = 'none'
  private progress: UnspireUpdateProgress | undefined
  /** The downloaded installer, once it has matched the signed manifest. */
  private installer: string | undefined
  private checking = false

  constructor(private readonly options: UnspireUpdaterOptions) {}

  start() {
    // An installed update leaves its installer behind, since it ran from there while Unspire was
    // closed. Clearing it here can't race a download: none starts before the first check.
    rm(updateDir(), { recursive: true, force: true }).catch(err => {
      logger.warning(`Couldn't remove an earlier update download: ${getErrorStack(err)}`)
    })
    const check = () => {
      this.check().catch(err => {
        logger.error(`Error checking for an Unspire update: ${getErrorStack(err)}`)
      })
    }
    setTimeout(check, FIRST_CHECK_DELAY_MS)
    setInterval(check, CHECK_INTERVAL_MS)
  }

  state(): UnspireUpdateState {
    return {
      phase: this.phase,
      version: this.manifest?.version,
      required: this.manifest?.required ?? false,
      progress: this.progress,
      inGame: this.options.inGame(),
    }
  }

  private publishState() {
    this.options.publish(this.state())
  }

  async check() {
    if (this.checking || this.phase === 'downloading' || this.phase === 'installing') return
    this.checking = true
    try {
      const reply = await this.options.session.fetch(this.options.origin + '/updates/update.json', {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      })
      if (reply.status === 404) return
      if (!reply.ok) throw new Error(`HTTP ${reply.status}`)
      const body = await reply.text()
      const manifest = body.length <= MAX_MANIFEST_BYTES ? readUpdateManifest(body) : undefined
      if (!manifest) {
        logger.warning('Ignoring an update manifest the Unspire release key did not sign')
        return
      }
      if (!isNewerVersion(manifest.version, app.getVersion())) return
      if (manifest.version === this.manifest?.version && manifest.sha512 === this.manifest.sha512) {
        return
      }
      logger.info(`Unspire ${manifest.version} is available`)
      this.manifest = manifest
      this.installer = undefined
      this.phase = 'available'
      this.progress = undefined
      this.publishState()
    } catch (err) {
      logger.warning(`Checking for an Unspire update failed: ${getErrorStack(err)}`)
    } finally {
      this.checking = false
    }
  }

  /** Downloads the update if it isn't yet, then installs it, unless a game is running. */
  async install() {
    const manifest = this.manifest
    if (!manifest || this.phase === 'downloading' || this.phase === 'installing') return
    if (this.options.inGame()) {
      this.publishState()
      return
    }
    try {
      const installer = this.installer ?? (await this.download(manifest))
      if (this.options.inGame()) {
        this.phase = 'available'
        this.progress = undefined
        this.publishState()
        return
      }
      this.phase = 'installing'
      this.progress = undefined
      this.publishState()
      await this.run(manifest, installer)
    } catch (err) {
      logger.error(`Updating Unspire to ${manifest.version} failed: ${getErrorStack(err)}`)
      this.phase = 'error'
      this.progress = undefined
      this.publishState()
    }
  }

  private async download(manifest: UpdateManifest) {
    this.phase = 'downloading'
    this.progress = { bytesTransferred: 0, totalBytes: manifest.size, bytesPerSecond: 0 }
    this.publishState()

    const dir = updateDir()
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
    const partial = path.join(dir, manifest.file + '.partial')
    const reply = await this.options.session.fetch(
      this.options.origin + '/updates/' + encodeURIComponent(manifest.file),
      { cache: 'no-store', redirect: 'error' },
    )
    if (!reply.ok || !reply.body) throw new Error(`HTTP ${reply.status}`)

    const hash = createHash('sha512')
    const started = Date.now()
    let received = 0
    let reported = 0
    const source = Readable.fromWeb(reply.body as WebReadableStream<Uint8Array>)
    source.on('data', (chunk: Buffer) => {
      received += chunk.length
      if (received > manifest.size) {
        source.destroy(new Error('The download is larger than the signed release'))
        return
      }
      hash.update(chunk)
      const now = Date.now()
      if (now - reported >= PROGRESS_INTERVAL_MS) {
        reported = now
        this.progress = {
          bytesTransferred: received,
          totalBytes: manifest.size,
          bytesPerSecond: received / Math.max((now - started) / 1000, 0.001),
        }
        this.publishState()
      }
    })
    await pipeline(source, createWriteStream(partial))
    if (received !== manifest.size || hash.digest('base64') !== manifest.sha512) {
      throw new Error('The download does not match the signed release')
    }
    const installer = path.join(dir, manifest.file)
    await rename(partial, installer)
    this.installer = installer
    return installer
  }

  private async run(manifest: UpdateManifest, installer: string) {
    const script = path.join(path.dirname(installer), 'install.cmd')
    await writeFile(script, installScript(installer, process.execPath, process.argv.slice(1)))
    logger.info(`Installing Unspire ${manifest.version} and starting it again`)
    spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', script], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref()
    this.options.quit(`installing Unspire ${manifest.version}`)
  }
}
