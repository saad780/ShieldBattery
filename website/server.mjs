// The Unspire website: home, changelog and credits, with downloads from the build pipeline's GitHub
// releases. No dependencies and no browser scripts.
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { builds, thirdParty } from './builds.mjs'
import { changelogPage, creditsPage, homePage, notFoundPage } from './pages.mjs'

const PORT = Number(process.env.PORT ?? 8080)
const ASSETS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets')
const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
}

const SECURITY_HEADERS = {
  'content-security-policy':
    "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; " +
    "form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'cross-origin-opener-policy': 'same-origin',
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers })
  res.end(body)
}

function html(res, status, body) {
  send(res, status, body, {
    'content-type': 'text/html; charset=utf-8',
    // The site's CSP forbids injected scripts. During a rolling deploy, an older instance
    // may also return a temporary 404 for assets referenced by a newer instance.
    'cache-control': status === 200 ? 'public, max-age=60, no-transform' : 'no-store, no-transform',
  })
}

/** Builds, or none if GitHub can't be reached and nothing is cached: pages still render. */
async function safeBuilds() {
  try {
    return await builds()
  } catch {
    return []
  }
}

async function route(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, '', { allow: 'GET, HEAD' })
    return
  }
  switch (url.pathname) {
    case '/':
      html(res, 200, homePage(await safeBuilds()))
      return
    case '/changelog':
      html(res, 200, changelogPage(await safeBuilds()))
      return
    case '/credits': {
      let packages
      try {
        packages = await thirdParty()
      } catch {
        packages = undefined
      }
      html(res, 200, creditsPage(packages))
      return
    }
    case '/download': {
      const latest = (await safeBuilds())[0]
      if (!latest) {
        html(res, 503, notFoundPage('No build is available yet. Try again in a few minutes.'))
        return
      }
      send(res, 302, '', { location: latest.installer.url, 'cache-control': 'no-cache' })
      return
    }
    case '/healthz':
      send(res, 200, 'ok', { 'content-type': 'text/plain' })
      return
  }
  const asset = /^\/assets\/([a-z0-9-]+\.[a-z0-9]+)$/.exec(url.pathname)
  if (asset && Object.hasOwn(TYPES, path.extname(asset[1]))) {
    try {
      const body = await readFile(path.join(ASSETS, asset[1]))
      send(res, 200, body, {
        'content-type': TYPES[path.extname(asset[1])],
        'cache-control': 'public, max-age=3600',
      })
    } catch {
      html(res, 404, notFoundPage())
    }
    return
  }
  html(res, 404, notFoundPage())
}

http
  .createServer((req, res) => {
    route(req, res).catch(err => {
      console.error(err)
      if (!res.headersSent) html(res, 500, notFoundPage('Something went wrong on our side.'))
    })
  })
  .listen(PORT, () => console.log(`Unspire site on :${PORT}`))
