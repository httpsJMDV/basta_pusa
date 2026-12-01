import { safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isSkinChoice } from '../shared/skins'
import type { PetProfile, Prefs, SoulCard } from '../shared/types'
import { EMPTY_MEMORY, type SoulMemory } from './soul/soul'
import { upgradeProfile } from './soul/profile'
import { journalFrom, type JournalData } from './soul/journal'

interface SettingsFile {
  version: 1
  profile: PetProfile | null
  card: SoulCard | null
  /** Groq keys, encrypted with Windows' own protection (DPAPI) via Electron's safeStorage. */
  keys: { key1?: string; key2?: string }
  prefs: Prefs
}

export type KeySlot = 'key1' | 'key2'

function readJson<T>(path: string): T | null {
  if (!existsSync(path)) return null
  try {
    const raw = readFileSync(path, 'utf8')
    return JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw) as T
  } catch {
    return null
  }
}

/** Writes to a temp file first, so a crash mid-write cannot leave a half-written file. */
function writeJson(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path + '.tmp', JSON.stringify(data, null, 2))
  renameSync(path + '.tmp', path)
}

/** The pet's profile, its soul card and the Groq keys, kept in AppData. */
export class Settings {
  private data: SettingsFile

  constructor(private readonly path: string) {
    const saved = readJson<Partial<SettingsFile>>(path)
    this.data = {
      version: 1,
      profile: saved?.profile ? upgradeProfile(saved.profile) : null,
      card: saved?.card ?? null,
      keys: saved?.keys ?? {},
      prefs: {
        sounds: saved?.prefs?.sounds !== false,
        mischief: saved?.prefs?.mischief !== false,
        skin: isSkinChoice(saved?.prefs?.skin) ? saved.prefs.skin : 'classic',
        startWithWindows: saved?.prefs?.startWithWindows !== false
      }
    }
  }

  get profile(): PetProfile | null {
    return this.data.profile
  }

  get card(): SoulCard | null {
    return this.data.card
  }

  setPet(profile: PetProfile, card: SoulCard): void {
    this.data.profile = profile
    this.data.card = card
    this.save()
  }

  get prefs(): Prefs {
    return this.data.prefs
  }

  setPrefs(p: Partial<Prefs>): void {
    this.data.prefs = { ...this.data.prefs, ...p }
    this.save()
  }

  hasKey(slot: KeySlot): boolean {
    return Boolean(this.data.keys[slot])
  }

  /** The saved key, decrypted, or null. */
  key(slot: KeySlot): string | null {
    const stored = this.data.keys[slot]
    if (!stored) return null
    try {
      return safeStorage.decryptString(Buffer.from(stored, 'base64'))
    } catch {
      return null // saved on another Windows account or machine
    }
  }

  /** Saves new keys; a blank one keeps whatever was there. */
  setKeys(keys: Partial<Record<KeySlot, string>>): void {
    let changed = false
    for (const slot of ['key1', 'key2'] as const) {
      const value = keys[slot]?.trim()
      if (!value) continue
      if (!safeStorage.isEncryptionAvailable())
        throw new Error('Windows cannot encrypt the key on this account, so it was not saved.')
      this.data.keys[slot] = safeStorage.encryptString(value).toString('base64')
      changed = true
    }
    if (changed) this.save()
  }

  private save(): void {
    writeJson(this.path, this.data)
  }
}

export function loadMemory(path: string): SoulMemory {
  const saved = readJson<Partial<SoulMemory>>(path)
  return {
    ...EMPTY_MEMORY,
    ...saved,
    diary: Array.isArray(saved?.diary)
      ? saved.diary.filter((l): l is string => typeof l === 'string').slice(-12)
      : []
  }
}

export function saveMemory(path: string, m: SoulMemory): void {
  writeJson(path, m)
}

export function loadJournal(path: string): JournalData {
  return journalFrom(readJson<unknown>(path))
}

export function saveJournal(path: string, j: JournalData): void {
  writeJson(path, j)
}
