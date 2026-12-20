import { readFile } from 'node:fs/promises'

// Unspire builds, as the build pipeline publishes them: one GitHub release per build, tagged
// unspire-<version>-<commit>, with the installer and the build's third-party list attached.

export const REPO = process.env.UNSPIRE_REPO ?? 'saad780/ShieldBattery'
export const BRANCH = process.env.UNSPIRE_BRANCH ?? 'rallyroom'
const TAG = /^unspire-(\d+\.\d+\.\d+)-([0-9a-f]{7,40})$/
const FRESH_MS = 5 * 60 * 1000

const cache = new Map()

/**
 * `load()`'s result, kept for FRESH_MS. If loading fails, the last good result is kept serving, so
 * a GitHub hiccup doesn't take the site's downloads down with it.
 */
async function cached(key, load) {
  const entry = cache.get(key)
  if (entry && Date.now() - entry.at < FRESH_MS) return entry.value
  try {
    const value = await load()
    cache.set(key, { at: Date.now(), value })
    return value
  } catch (err) {
    console.error(`Loading ${key} failed: ${err?.message ?? err}`)
    if (entry) return entry.value
    throw err
  }
}

async function github(path) {
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': 'unspire-site',
    'x-github-api-version': '2022-11-28',
  }
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const reply = await fetch(`https://api.github.com${path}`, {
    headers,
    signal: AbortSignal.timeout(10_000),
  })
  if (!reply.ok) throw new Error(`GitHub ${path}: HTTP ${reply.status}`)
  return reply.json()
}

/** Published builds, newest first. UNSPIRE_PREVIEW_BUILDS names a JSON file of them for local previews. */
export function builds() {
  if (process.env.UNSPIRE_PREVIEW_BUILDS) {
    return readFile(process.env.UNSPIRE_PREVIEW_BUILDS, 'utf8').then(JSON.parse)
  }
  return cached('builds', async () => {
    const releases = await github(`/repos/${REPO}/releases?per_page=60`)
    return releases
      .filter(r => !r.draft && TAG.test(r.tag_name))
      .map(r => {
        const [, version, commit] = TAG.exec(r.tag_name)
        const installer = r.assets.find(a => /\.exe$/i.test(a.name))
        const thirdParty = r.assets.find(a => a.name === 'third-party.json')
        return {
          version,
          commit,
          date: r.published_at,
          notes: r.body ?? '',
          page: r.html_url,
          installer: installer && {
            name: installer.name,
            size: installer.size,
            url: installer.browser_download_url,
          },
          thirdPartyUrl: thirdParty?.browser_download_url,
        }
      })
      .filter(b => b.installer)
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  })
}

/** The packages and crates the newest build ships, as the pipeline listed them. */
export async function thirdParty() {
  const latest = (await builds()).find(b => b.thirdPartyUrl)
  if (!latest) return undefined
  return cached(`third-party ${latest.commit}`, async () => {
    const reply = await fetch(latest.thirdPartyUrl, { signal: AbortSignal.timeout(20_000) })
    if (!reply.ok) throw new Error(`third-party.json: HTTP ${reply.status}`)
    return { ...(await reply.json()), version: latest.version, commit: latest.commit }
  })
}
