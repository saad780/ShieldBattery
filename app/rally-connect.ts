import { app, BrowserWindow, clipboard, net, Session, session } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { UNSPIRE_UPDATED_FLAG } from '../common/unspire-update'
import currentSession from './current-session'
import { serverOrigin } from './rally-server'
import {
  privateCertificate,
  verifyAuthorityCertificate,
  verifyPrivateCertificate,
} from './rally-trust'

/** Runs before the site renderer, without network access, preload or access to saved accounts. */
export async function chooseServer() {
  const file = path.join(app.getPath('userData'), 'servers.json')
  const previous = await readFile(file, 'utf8')
    .then(data => JSON.parse(data))
    .catch(() => null)
  const install = typeof previous?.install === 'string' ? previous.install : randomUUID()
  const addresses: string[] = Array.isArray(previous?.addresses)
    ? previous.addresses
        .filter((a: unknown) => typeof a === 'string' && serverOrigin(a))
        .slice(0, 8)
    : []
  const picker = new BrowserWindow({
    width: 525,
    height: 528,
    resizable: false,
    autoHideMenuBar: true,
    title: 'Unspire',
    backgroundColor: '#0e0b17',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  picker.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const page = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action https://connect.invalid">
<title>Unspire</title><style>
body{margin:0;padding:38px 40px;min-height:100vh;box-sizing:border-box;background:radial-gradient(ellipse 80% 55% at 85% -10%,rgb(116 72 240/.35),transparent 70%),#0e0b17;color:#f2eeff;font:15px system-ui}
header{display:flex;align-items:center;gap:14px;margin:0 0 8px}h1{margin:0;line-height:0}p{color:#b8afd6;margin:0 0 26px;letter-spacing:.3px}
label{color:#d3cdec}input,button{font:inherit;border-radius:8px;width:100%;padding:12px;box-sizing:border-box}
input{background:#191230;color:#f2eeff;border:1px solid #3a2482;margin:8px 0 14px;outline:none}input:focus{border-color:#7448f0;box-shadow:0 0 0 3px rgb(116 72 240/.3)}
button{border:0;background:linear-gradient(135deg,#7448f0,#5631c2);color:#fff;font-weight:600;letter-spacing:.4px;cursor:pointer}button:hover{filter:brightness(1.1)}
#status{display:block;margin-top:14px;color:#7ef0ff}
</style><header><svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 64 64"> <defs>  <linearGradient id="arm" x1="0" y1="0" x2="0" y2="1">   <stop offset="0" stop-color="#7ef0ff"/>   <stop offset="0.5" stop-color="#8f66ff"/>   <stop offset="1" stop-color="#5b30da"/>  </linearGradient>  <linearGradient id="core" x1="0" y1="0" x2="0" y2="1">   <stop offset="0" stop-color="#f1ecff"/>   <stop offset="1" stop-color="#b49aff"/>  </linearGradient> </defs> <path d="M4 2 L21.5 28 L32 50 L32 62 L13 36 Z" fill="url(#arm)"/> <path d="M60 2 L42.5 28 L32 50 L32 62 L51 36 Z" fill="url(#arm)"/> <path d="M21.5 5 L42.5 5 L32 40 Z" fill="url(#core)"/></svg><h1 aria-label="Unspire"><svg xmlns="http://www.w3.org/2000/svg" width="168" height="36" viewBox="-2 -5 98 21"> <g fill="none" stroke="#f2eeff" stroke-width="2.4" stroke-linecap="square" stroke-linejoin="miter" stroke-miterlimit="1.4">  <path d="M1 1 V13 H9 V1"/>  <path d="M16 13 V1 L24 13 V1"/>  <path d="M39 1 H31 V7 H39 V13 H31"/>  <path d="M46 13 V1 H54 V7 H46"/>  <path d="M70 13 V1 H78 V7 H70 M74.5 8.2 L78 13"/>  <path d="M93 1 H85 V13 H93 M85 7 H91"/> </g> <path d="M60 14.2 L62.2 -4 L64.4 14.2 Z" fill="#f2eeff"/></svg></h1></header><p>Private multiplayer for StarCraft</p>
<form action="https://connect.invalid/"><label>Server IP address<input autofocus required autocomplete="off" name="ip" list="previous" placeholder="192.0.2.1 or 192.0.2.1:443" maxlength="21" value="${addresses[0] ?? ''}"></label>
<datalist id="previous">${addresses.map(a => '<option value="' + a + '">').join('')}</datalist>
<button>Connect to server</button><button name="copy" value="1" style="margin-top:8px;background:#241d3a;color:#f2eeff">Copy server address</button><button formnovalidate name="lan" value="1" style="margin-top:18px;background:transparent;border:1px solid #66528d;color:#7ef0ff">Play on LAN</button><output id="status" aria-live="polite"></output></form></html>`
  await picker.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page))
  return new Promise<BrowserWindow | { lan: BrowserWindow } | undefined>(resolve => {
    picker.once('closed', () => resolve(undefined))
    let pending = false
    const status = (message: string) =>
      picker.webContents.executeJavaScript(
        'document.getElementById("status").textContent=' + JSON.stringify(message),
      )
    const submit = async (url: string) => {
      if (pending || !url.startsWith('https://connect.invalid/?')) return
      if (new URL(url).searchParams.has('lan')) {
        pending = true
        picker.hide()
        resolve({ lan: picker })
        return
      }
      const origin = serverOrigin(new URL(url).searchParams.get('ip') ?? '')
      if (!origin) {
        await status('Enter a valid IPv4 address and optional port.')
        return
      }
      if (new URL(url).searchParams.has('copy')) {
        await clipboard.writeText(new URL(origin).host)
        await status('Server address copied.')
        return
      }
      pending = true
      try {
        await status('Checking the server…')
        const ip = new URL(origin).hostname
        const pin = await privateCertificate(ip)
        const configureTrust = (target: Session) => {
          target.setCertificateVerifyProc((req, done) => {
            // Preserve normal validation everywhere except the server being connected to.
            if (req.hostname !== ip) {
              done(req.errorCode)
              return
            }
            // Chromium knows neither the Unspire authority nor a private self-signed leaf, so
            // ERR_CERT_AUTHORITY_INVALID is expected for both. A certificate the authority signed
            // is trusted for any server. Otherwise a certificate placed for this IP is required
            // when there is one, and Chromium's own public trust decides when there is none.
            const certificate = req.certificate.data
            const trusted =
              (req.errorCode === 0 || req.errorCode === -202) &&
              (verifyAuthorityCertificate(ip, certificate) ||
                (pin ? verifyPrivateCertificate(ip, pin, certificate) : req.errorCode === 0))
            done(trusted ? 0 : -2)
          })
        }
        configureTrust(session.defaultSession)
        const reply = await net.fetch(origin + '/config', {
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        })
        if (!reply.ok || (await reply.json()).rallyRoomProtocol !== 1) {
          await status('This address is not a compatible Unspire server.')
          return
        }
        if (picker.isDestroyed()) return
        const host = new URL(origin).host
        await writeFile(
          file,
          JSON.stringify({
            install,
            addresses: [host, ...addresses.filter(a => a !== host)].slice(0, 8),
          }),
          { mode: 0o600 },
        )
        process.env.SB_SERVER = origin
        process.env.SB_SESSION = createHash('sha256')
          .update(JSON.stringify([install, process.env.SB_SESSION, origin]))
          .digest('hex')
          .slice(0, 24)
        configureTrust(currentSession())
        picker.hide()
        resolve(picker)
      } catch {
        if (!picker.isDestroyed())
          await status('Connection failed. Check the address and HTTPS certificate.')
      } finally {
        pending = false
      }
    }
    picker.webContents.on('will-navigate', (event, url) => {
      event.preventDefault()
      submit(url).catch(() => {
        if (!picker.isDestroyed()) picker.close()
      })
    })
    // Started again by the updater: reconnect to the server it was using, as Connect would.
    if (process.argv.includes(UNSPIRE_UPDATED_FLAG) && addresses[0]) {
      submit('https://connect.invalid/?ip=' + encodeURIComponent(addresses[0])).catch(() => {
        if (!picker.isDestroyed()) picker.close()
      })
    }
  })
}
