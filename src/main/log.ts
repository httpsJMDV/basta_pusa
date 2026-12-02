import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { format } from 'node:util'

// Pusa's log: what it printed (and any crash) goes to pusa.log in its AppData folder, so a
// problem on the installed app can be looked at afterwards. At about 1 MB the log becomes
// pusa.old.log and a new one starts, so it never grows past 2 MB in all.

const MAX_BYTES = 1_000_000

export interface Log {
  /** The log file. */
  file: string
  write(level: string, args: unknown[]): void
}

export function createLog(dir: string, maxBytes = MAX_BYTES, now = () => new Date()): Log {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'pusa.log')
  const old = join(dir, 'pusa.old.log')
  let size = 0
  try {
    size = statSync(file).size
  } catch {
    // no log yet
  }
  return {
    file,
    write(level, args) {
      const line = `${now().toISOString()} ${level.padEnd(5)} ${format(...args)}\n`
      const bytes = Buffer.byteLength(line)
      try {
        if (size > 0 && size + bytes > maxBytes) {
          renameSync(file, old)
          size = 0
        }
        appendFileSync(file, line)
        size += bytes
      } catch {
        // A log that cannot be written must never stop the cat.
      }
    }
  }
}

/** Copies everything printed (and crashes) into the log. Returns the log file. */
export function startLog(dir: string, version: string): string {
  const log = createLog(dir)
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    const print = console[level].bind(console)
    console[level] = (...args: unknown[]): void => {
      print(...args)
      log.write(level === 'log' ? 'info' : level, args)
    }
  }
  process.on('uncaughtException', (err) => log.write('crash', [err]))
  process.on('unhandledRejection', (err) => log.write('crash', ['a promise failed:', err]))
  log.write('info', [`Pusa ${version} started (${process.platform} ${process.arch})`])
  return log.file
}
