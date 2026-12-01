/**
 * Normalize a persisted timestamp (Date from old IndexedDB records, ISO string
 * from JSON, or epoch ms) to epoch ms. Invalid or missing values become 0.
 */
export const toEpochMs = (v: Date | string | number | undefined | null): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? 0 : v.getTime()
  if (typeof v === 'string') {
    const t = new Date(v).getTime()
    return Number.isNaN(t) ? 0 : t
  }
  return 0
}
