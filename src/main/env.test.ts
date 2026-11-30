import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readEnvFile } from './env'

describe('readEnvFile', () => {
  it('reads KEY=value lines, skipping comments and blanks', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pusa-env-'))
    try {
      const path = join(dir, '.env')
      const bom = String.fromCharCode(0xfeff)
      writeFileSync(
        path,
        `${bom}# keys\r\nGROQ_API_KEY_1=gsk_abc\r\n\r\nMODEL_THINK = "openai/gpt-oss-20b"\nEMPTY=\nnot a line\n`
      )
      expect(readEnvFile(path)).toEqual({
        GROQ_API_KEY_1: 'gsk_abc',
        MODEL_THINK: 'openai/gpt-oss-20b',
        EMPTY: ''
      })
      expect(readEnvFile(join(dir, 'missing'))).toEqual({})
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
