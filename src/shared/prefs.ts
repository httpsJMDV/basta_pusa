// Checking settings that come from the settings file or the menu.

/** A volume from 0 to 1; anything else is the usual 0.7. */
export function cleanVolume(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.7
}

/** "MM-DD" for a real day of the year (Feb 29 allowed), else null. */
export function cleanBirthday(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{2}-\d{2}$/.test(v)) return null
  const [m, d] = v.split('-').map(Number)
  const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return m >= 1 && m <= 12 && d >= 1 && d <= days[m - 1] ? v : null
}
