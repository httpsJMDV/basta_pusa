// Odd hyphens (U+2010 hyphen, U+2011 non-breaking hyphen) that models like to use; shown as a
// plain "-". Built from char codes so no invisible character sits in the source.
const ODD_HYPHENS = new RegExp(
  `[${String.fromCharCode(0x2010)}${String.fromCharCode(0x2011)}]`,
  'g'
)

/** A trimmed single-line string of at most `max` characters, or '' for anything else. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return ''
  return v.replace(ODD_HYPHENS, '-').replace(/\s+/g, ' ').trim().slice(0, max)
}
