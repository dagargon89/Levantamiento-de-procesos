const STOP_WORDS = new Set([
  'DE',
  'DEL',
  'LA',
  'LAS',
  'EL',
  'LOS',
  'Y',
  'E',
  'EN',
  'A',
  'PARA',
]);

/**
 * Collapses repeated whitespace and trims a display string.
 */
export function cleanDisplayName(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Removes accents/diacritics, normalizes spaces, and lowercases for case/accent-insensitive uniqueness.
 */
export function normalizeText(value: string): string {
  return cleanDisplayName(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Strips accents and uppercases text.
 */
function stripAccentsUpper(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

/**
 * Rule 6.1: Compute area abbreviation.
 * 1. Remove accents & uppercase.
 * 2. Split by any non-alphanumeric character.
 * 3. Discard stop words (de, del, la, las, el, los, y, e, en, a, para).
 * 4. If 1 word remains, take first 3 letters.
 * 5. If multiple words remain, take first letter of first 4 words.
 */
export function computeAreaAbbr(nombre: string): string {
  const cleaned = stripAccentsUpper(nombre);
  const tokens = cleaned
    .split(/[^A-Z0-9]+/)
    .filter((t) => t.length > 0 && !STOP_WORDS.has(t));

  if (tokens.length === 0) {
    const fallback = cleaned.replace(/[^A-Z0-9]/g, '');
    return fallback.slice(0, 3);
  }
  if (tokens.length === 1) {
    return tokens[0].slice(0, 3);
  }
  return tokens
    .slice(0, 4)
    .map((t) => t[0])
    .join('');
}

/**
 * Rule 6.1: Compute entity abbreviation (same rule as area, capped to 4 letters).
 */
export function computeEntityAbbr(nombre: string): string {
  const cleaned = stripAccentsUpper(nombre);
  const tokens = cleaned
    .split(/[^A-Z0-9]+/)
    .filter((t) => t.length > 0 && !STOP_WORDS.has(t));

  if (tokens.length === 0) {
    return cleaned.replace(/[^A-Z0-9]/g, '').slice(0, 4);
  }
  if (tokens.length === 1) {
    return tokens[0].slice(0, 4);
  }
  return tokens
    .slice(0, 4)
    .map((t) => t[0])
    .join('');
}

export function buildPrefix(entityAbbr: string, areaAbbr: string): string {
  const e = stripAccentsUpper(entityAbbr).replace(/[^A-Z0-9]/g, '');
  const a = stripAccentsUpper(areaAbbr).replace(/[^A-Z0-9]/g, '');
  if (!e || !a) return '';
  return `${e}-${a}`;
}

export function formatCode(prefix: string, consecutivo: number): string {
  if (!prefix || !Number.isFinite(consecutivo) || consecutivo <= 0) return '';
  return `${prefix}-${String(consecutivo).padStart(2, '0')}`;
}

export function slugifyFilename(value: string): string {
  const base = normalizeText(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'proceso';
}
