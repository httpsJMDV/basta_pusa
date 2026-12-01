import { app } from 'electron'
import { readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import type { PetBundle, PetConfig } from '../shared/types'

const SOUND_TYPES = new Set(['.ogg', '.opus', '.mp3', '.wav', '.webm'])
const MAX_SOUND_BYTES = 2 * 1024 * 1024

/** pets/ next to package.json while developing; in the installed app it sits in resources/. */
export function petsDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'pets') : join(app.getAppPath(), 'pets')
}

export function loadPet(id: string): PetBundle {
  const dir = join(petsDir(), id)
  const config = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as PetConfig

  const files = new Set([
    config.sheet,
    ...Object.values(config.animations).map((a) => a?.sheet),
    ...Object.values(config.skins ?? {}),
    config.items
  ])
  const sheets: Record<string, Uint8Array> = {}
  for (const file of files) if (file) sheets[file] = readFileSync(inside(dir, file))

  // A missing or odd sound file is skipped, never fatal: the cat falls back to made-up sounds.
  const sounds: Record<string, Uint8Array> = {}
  for (const file of new Set(Object.values(config.sounds ?? {}).flat())) {
    try {
      const path = inside(dir, file)
      if (!SOUND_TYPES.has(extname(path).toLowerCase())) continue
      if (statSync(path).size > MAX_SOUND_BYTES) continue
      sounds[file] = readFileSync(path)
    } catch {
      console.warn(`[pet] sound "${file}" could not be read`)
    }
  }
  return { config, sheets, sounds }
}

/** The full path of a file the config names, which must stay inside the pet folder. */
function inside(dir: string, file: string): string {
  const path = normalize(join(dir, file))
  if (!path.startsWith(dir + sep)) throw new Error(`"${file}" is outside the pet folder`)
  return path
}
