import { app, BrowserWindow, clipboard, net, Session, session } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import currentSession from './current-session'
import { serverOrigin } from './rally-server'
import { privateCertificate, verifyPrivateCertificate } from './rally-trust'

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
    height: 465,
    resizable: false,
    autoHideMenuBar: true,
    title: 'RallyRoom',
    backgroundColor: '#101827',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  picker.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const page = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action https://connect.invalid">
<title>RallyRoom</title><style>
body{margin:40px;background:#101827;color:#f3f7fc;font:15px system-ui}h1{font-size:30px;margin:0 0 6px}p{color:#bbc8dc;margin:0 0 24px}b{color:#71e2cc}
input,button{font:inherit;border-radius:7px;width:100%;padding:12px;box-sizing:border-box}
input{background:#18263c;color:white;border:1px solid #526783;margin:8px 0 14px}button{border:0;background:#71e2cc;color:#102032;font-weight:600;cursor:pointer}#status{display:block;margin-top:14px;color:#ffcc83}
</style><h1>Rally<b>Room</b></h1><p>Private multiplayer for StarCraft</p>
<form action="https://connect.invalid/"><label>Server IP address<input autofocus required autocomplete="off" name="ip" list="previous" placeholder="192.0.2.1 or 192.0.2.1:443" maxlength="21" value="${addresses[0] ?? ''}"></label>
<datalist id="previous">${addresses.map(a => '<option value="' + a + '">').join('')}</datalist>
<button>Connect to server</button><button name="copy" value="1" style="margin-top:8px;background:#25364d;color:#fff">Copy server address</button><output id="status" aria-live="polite"></output></form></html>`
  await picker.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page))
  return new Promise<BrowserWindow | undefined>(resolve => {
    picker.once('closed', () => resolve(undefined))
    let pending = false
    const status = (message: string) =>
      picker.webContents.executeJavaScript(
        'document.getElementById("status").textContent=' + JSON.stringify(message),
      )
    const submit = async (url: string) => {
      if (pending || !url.startsWith('https://connect.invalid/?')) return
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
          if (!pin) {
            target.setCertificateVerifyProc(null)
            return
          }
          target.setCertificateVerifyProc((req, done) => {
            // Preserve normal validation everywhere except the explicitly provisioned host.
            if (req.hostname !== ip) {
              done(req.errorCode)
              return
            }
            // Chromium's ERR_CERT_AUTHORITY_INVALID is expected for a private self-signed leaf.
            const trusted =
              (req.errorCode === 0 || req.errorCode === -202) &&
              verifyPrivateCertificate(ip, pin, req.certificate.data)
            done(trusted ? 0 : -2)
          })
        }
        configureTrust(session.defaultSession)
        const reply = await net.fetch(origin + '/config', {
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        })
        if (!reply.ok || (await reply.json()).rallyRoomProtocol !== 1) {
          await status('This address is not a compatible RallyRoom server.')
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
  })
}
