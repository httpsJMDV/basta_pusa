import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createLog } from './log'

let dir = ''
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('the log file', () => {
  it('writes a line with the time and level', () => {
    dir = mkdtempSync(join(tmpdir(), 'pusa-log-'))
    const log = createLog(dir, 1000, () => new Date('2026-12-02T10:00:00Z'))
    log.write('warn', ['could not look at the screen', { code: 7 }])
    expect(readFileSync(log.file, 'utf8')).toBe(
      '2026-12-02T10:00:00.000Z warn  could not look at the screen { code: 7 }\n'
    )
  })

  it('starts a new log when it gets too big, keeping only the one before', () => {
    dir = mkdtempSync(join(tmpdir(), 'pusa-log-'))
    const log = createLog(dir, 200)
    for (let i = 0; i < 12; i++) log.write('info', [`line ${i} `.padEnd(40, '.')])
    const now = readFileSync(log.file, 'utf8')
    const old = readFileSync(join(dir, 'pusa.old.log'), 'utf8')
    expect(now.length).toBeLessThanOrEqual(200)
    expect(old.length).toBeLessThanOrEqual(200)
    expect(now).toContain('line 11')
    expect(existsSync(join(dir, 'pusa.old.old.log'))).toBe(false)
  })
})
