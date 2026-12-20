import { UNSPIRE_UPDATED_FLAG } from '../common/unspire-update'

/**
 * A command script that runs `installer` silently once Unspire has closed, then starts `exe` again
 * with `args` (whatever Unspire was started with, so a shortcut's options carry over) and the flag
 * that has it reconnect to the same server. Batch files expand `%`, so it is doubled; an argument
 * holding a quote can't be passed through and is left out.
 */
export function installScript(installer: string, exe: string, args: readonly string[]) {
  const quote = (s: string) => '"' + s.replace(/%/g, '%%') + '"'
  const relaunch = [
    exe,
    ...args.filter(a => a !== UNSPIRE_UPDATED_FLAG && !a.includes('"')),
    UNSPIRE_UPDATED_FLAG,
  ]
  return [
    '@echo off',
    `start "" /wait ${quote(installer)} --updated /S`,
    `start "" ${relaunch.map(quote).join(' ')}`,
    '',
  ].join('\r\n')
}
