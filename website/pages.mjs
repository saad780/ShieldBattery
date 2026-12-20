import { BRANCH, REPO } from './builds.mjs'
import { CREDITS, FEATURES, GETTING_STARTED, TRADEMARKS } from './content.mjs'

const GITHUB = `https://github.com/${REPO}`
const SOURCE = `${GITHUB}/tree/${BRANCH}`
const OPERATOR_GUIDE = `${GITHUB}/blob/${BRANCH}/deployment/unspire/README.md`

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function date(iso) {
  return new Date(iso).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

function megabytes(bytes) {
  return `${Math.round(bytes / 1024 / 1024)} MB`
}

const WORDMARK = `<svg class="wordmark" viewBox="-2 -5 98 21" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square" stroke-linejoin="miter" stroke-miterlimit="1.4"><path d="M1 1 V13 H9 V1"/><path d="M16 13 V1 L24 13 V1"/><path d="M39 1 H31 V7 H39 V13 H31"/><path d="M46 13 V1 H54 V7 H46"/><path d="M70 13 V1 H78 V7 H70 M74.5 8.2 L78 13"/><path d="M93 1 H85 V13 H93 M85 7 H91"/></g><path d="M60 14.2 L62.2 -4 L64.4 14.2 Z" fill="currentColor"/></svg>`

function layout({ title, description, active, body }) {
  const nav = [
    ['/#features', 'Features', 'features'],
    ['/changelog', 'Changelog', 'changelog'],
    ['/credits', 'Credits', 'credits'],
  ]
    .map(
      ([href, label, key]) =>
        `<a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a>`,
    )
    .join('')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="color-scheme" content="dark">
<link rel="icon" href="/assets/mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/site.css">
</head>
<body>
<header class="site-header">
  <a class="lockup" href="/" aria-label="Unspire home"><img src="/assets/mark.svg" alt="" width="28" height="28">${WORDMARK}</a>
  <nav>${nav}<a href="${GITHUB}" rel="noopener">GitHub</a></nav>
</header>
<main>
${body}
</main>
<footer class="site-footer">
  <p>Unspire is free and open source under the MIT License, built on <a href="https://github.com/ShieldBattery/ShieldBattery" rel="noopener">ShieldBattery</a>. <a href="/credits">Credits</a> · <a href="${SOURCE}" rel="noopener">Source</a></p>
  <p class="fine">${esc(TRADEMARKS)}</p>
</footer>
</body>
</html>`
}

function downloadBlock(latest) {
  if (!latest) {
    return `<p class="download-note">The first build is on its way. Check back in a few minutes, or <a href="${SOURCE}" rel="noopener">build it from source</a>.</p>`
  }
  return `<div class="download">
  <a class="button primary" href="/download">Download for Windows</a>
  <a class="button" href="${GITHUB}" rel="noopener">View on GitHub</a>
</div>
<p class="download-note">Unspire ${esc(latest.version)} · built ${esc(date(latest.date))} from <a href="${GITHUB}/commit/${esc(latest.commit)}" rel="noopener"><code>${esc(latest.commit.slice(0, 7))}</code></a> · ${esc(megabytes(latest.installer.size))} · <a href="/changelog">What's new</a></p>
<p class="download-note">Needs Windows 10 or 11 and StarCraft: Remastered. Unspire updates itself after that.</p>`
}

export function homePage(builds) {
  const latest = builds[0]
  const steps = GETTING_STARTED.map(
    (s, i) =>
      `<li><span class="step">${i + 1}</span><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></li>`,
  ).join('')
  const groups = FEATURES.map(
    g => `<section class="feature-group">
  <h3>${esc(g.title)}</h3>
  <ul class="features">${g.items
    .map(f => `<li><h4>${esc(f.name)}</h4><p>${esc(f.text)}</p></li>`)
    .join('')}</ul>
</section>`,
  ).join('\n')
  return layout({
    title: 'Unspire — private multiplayer for StarCraft: Remastered',
    description:
      'Unspire is a free, open-source fork of ShieldBattery for playing StarCraft: Remastered with friends on a server you host.',
    active: 'home',
    body: `<section class="hero">
  <p class="eyebrow">Private multiplayer for StarCraft: Remastered</p>
  <h1>Play StarCraft with your friends, on your own server.</h1>
  <p class="lead">Unspire is a free, open-source fork of ShieldBattery. It adds casual controls and a split console on top of the classic game, and runs on a server you host yourself.</p>
  ${downloadBlock(latest)}
</section>
<section class="steps">
  <h2>Getting started</h2>
  <ol>${steps}</ol>
</section>
<section id="features">
  <h2>What Unspire adds to ShieldBattery</h2>
  ${groups}
</section>
<section class="host">
  <h2>Host your own server</h2>
  <p>An Unspire server is a handful of containers you run at home or on a small machine. The operator guide covers setup, invitations, certificates and publishing updates.</p>
  <p><a class="button" href="${OPERATOR_GUIDE}" rel="noopener">Read the operator guide</a></p>
</section>`,
  })
}

/** Release notes as the pipeline writes them: "- " lines become a list, other lines paragraphs. */
function notes(text) {
  const out = []
  let list = []
  const flush = () => {
    if (list.length) out.push(`<ul>${list.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`)
    list = []
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('- ')) {
      list.push(line.slice(2))
    } else {
      flush()
      if (line) out.push(`<p>${esc(line)}</p>`)
    }
  }
  flush()
  return out.join('')
}

export function changelogPage(builds) {
  const entries = builds.length
    ? builds
        .map(
          (b, i) => `<article class="build">
  <header>
    <h2>Unspire ${esc(b.version)}${i === 0 ? ' <span class="badge">Latest</span>' : ''}</h2>
    <p class="meta">${esc(date(b.date))} · <a href="${GITHUB}/commit/${esc(b.commit)}" rel="noopener"><code>${esc(b.commit.slice(0, 7))}</code></a> · <a href="${esc(b.installer.url)}">Download (${esc(megabytes(b.installer.size))})</a> · <a href="${esc(b.page)}" rel="noopener">Release</a></p>
  </header>
  ${notes(b.notes)}
</article>`,
        )
        .join('\n')
    : '<p>No builds have been published yet.</p>'
  return layout({
    title: 'Changelog — Unspire',
    description: 'Every Unspire build, with what changed.',
    active: 'changelog',
    body: `<section class="page-head">
  <h1>Changelog</h1>
  <p class="lead">Unspire is built and tested automatically whenever its code changes. Each build lists the changes since the one before it.</p>
</section>
${entries}`,
  })
}

function packageTable(title, packages) {
  if (!packages?.length) return ''
  const rows = packages
    .map(
      p =>
        `<tr><td>${p.url ? `<a href="${esc(p.url)}" rel="noopener nofollow">${esc(p.name)}</a>` : esc(p.name)}</td><td>${esc(p.version)}</td><td>${esc(p.license)}</td></tr>`,
    )
    .join('')
  return `<details class="packages">
  <summary>${esc(title)} <span class="count">${packages.length}</span></summary>
  <table><thead><tr><th>Name</th><th>Version</th><th>License</th></tr></thead><tbody>${rows}</tbody></table>
</details>`
}

export function creditsPage(thirdParty) {
  const sections = CREDITS.map(
    s => `<section class="credit-group">
  <h2>${esc(s.title)}</h2>
  ${s.intro ? `<p>${esc(s.intro)}</p>` : ''}
  <ul class="credits">${s.items
    .map(
      c => `<li><h3>${c.url ? `<a href="${esc(c.url)}" rel="noopener">${esc(c.name)}</a>` : esc(c.name)}</h3>
    <p>${esc(c.text)}</p>${c.license ? `<p class="license">${esc(c.license)}</p>` : ''}</li>`,
    )
    .join('')}</ul>
</section>`,
  ).join('\n')
  const generated = thirdParty
    ? `<p>Every open-source package in Unspire ${esc(thirdParty.version)} (<code>${esc(thirdParty.commit.slice(0, 7))}</code>), listed by the build itself. Each installer also carries the full license texts.</p>
${packageTable('Rust crates (game DLL)', thirdParty.rust)}
${packageTable('JavaScript packages (app, client and server)', thirdParty.npm)}`
    : `<p>The full package list appears here once the first automated build is published. Each installer carries the full license texts.</p>`
  return layout({
    title: 'Credits — Unspire',
    description: 'The projects, people and packages Unspire is built on.',
    active: 'credits',
    body: `<section class="page-head">
  <h1>Credits</h1>
  <p class="lead">Unspire stands on a lot of other people's work. This page credits everything Unspire uses that it didn't write itself.</p>
</section>
${sections}
<section class="credit-group">
  <h2>Every open-source package</h2>
  ${generated}
</section>`,
  })
}

export function notFoundPage(message = "That page doesn't exist.") {
  return layout({
    title: 'Unspire',
    description: 'Unspire',
    active: '',
    body: `<section class="page-head"><h1>${esc(message)}</h1><p><a href="/">Back to the home page</a></p></section>`,
  })
}
