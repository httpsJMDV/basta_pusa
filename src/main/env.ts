import { existsSync, readFileSync } from 'node:fs'

/**
 * Reads a .env file (KEY=value lines). Only used while developing; the installed app keeps its
 * settings in AppData instead. Values are read at run time, never baked into the build.
 */
export function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {}
  const out: Record<string, string> = {}
  for (const raw of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = (raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw).trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1)
    out[key] = value
  }
  return out
}
