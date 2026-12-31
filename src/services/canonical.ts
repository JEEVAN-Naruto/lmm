/** Key-sorted JSON, so the same content always hashes to the same value. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonicalJson(x ?? null)).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, x]) => `${JSON.stringify(k)}:${canonicalJson(x)}`)
      .join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

/** ISO 8601 with the Indian offset, e.g. 2026-12-30T16:04:05.000+05:30 */
export function toIst(d: Date): string {
  return new Date(d.getTime() + 330 * 60_000).toISOString().replace('Z', '+05:30');
}
