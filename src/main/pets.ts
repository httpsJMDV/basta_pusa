import { app } from 'electron'
import { readFileSync } from 'node:fs'
import { join, normalize, sep } from 'node:path'
import type { PetBundle, PetConfig } from '../shared/types'

/** pets/ next to package.json while developing; in the installed app it sits in resources/. */
export function petsDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'pets') : join(app.getAppPath(), 'pets')
}

export function loadPet(id: string): PetBundle {
  const dir = join(petsDir(), id)
  const config = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8')) as PetConfig
  const files = new Set([config.sheet, ...Object.values(config.animations).map((a) => a?.sheet)])
  const sheets: Record<string, Uint8Array> = {}
  for (const file of files) {
    if (!file) continue
    const path = normalize(join(dir, file))
    if (!path.startsWith(dir + sep)) throw new Error(`Sheet "${file}" is outside the pet folder`)
    sheets[file] = readFileSync(path)
  }
  return { config, sheets }
}
