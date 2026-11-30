/** "late nights" → "Late nights": a capital first letter, the rest as written. */
export function sentence(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}
