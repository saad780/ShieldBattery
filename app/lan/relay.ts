import { execFile, spawn } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'

export interface RelayInfo {
  port: number
  cert: string
  tokens: string[]
}

export async function makeIdentity(executable: string) {
  const { stdout } = await promisify(execFile)(executable, ['identity'], {
    windowsHide: true,
    timeout: 10000,
  })
  const { cert, key } = JSON.parse(stdout) as { cert: string; key: string }
  return { cert, key, der: new X509Certificate(cert).raw.toString('base64') }
}

export function launchRelay(executable: string, bind: string, players: string[], died: () => void) {
  const child = spawn(executable, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  let ended = false
  const stop = () => {
    if (ended) return
    ended = true
    child.stdin.end()
  }
  const info = new Promise<RelayInfo>((resolve, reject) => {
    const failed = () => {
      reject(new Error('The local game relay could not start.'))
      if (!ended) {
        stop()
        died()
      }
    }
    const timeout = setTimeout(() => {
      child.kill()
      failed()
    }, 10000)
    const lines = createInterface({ input: child.stdout })
    child.once('error', failed)
    child.stdin.on('error', failed)
    child.once('exit', () => {
      clearTimeout(timeout)
      failed()
    })
    lines.once('line', line => {
      clearTimeout(timeout)
      try {
        const result = JSON.parse(line) as RelayInfo
        if (result.tokens.length !== players.length) throw new Error()
        resolve(result)
      } catch {
        failed()
      }
    })
    child.stdin.write(JSON.stringify({ bind, players }) + '\n')
  })
  return { info, stop }
}
