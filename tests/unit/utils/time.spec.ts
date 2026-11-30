import { describe, it, expect } from 'vitest'
import { toEpochMs } from '~/utils/time'

describe('toEpochMs', () => {
  it('passes numbers through', () => {
    expect(toEpochMs(1700000000000)).toBe(1700000000000)
  })

  it('converts Date and ISO string', () => {
    const d = new Date('2026-01-01T00:00:00Z')
    expect(toEpochMs(d)).toBe(d.getTime())
    expect(toEpochMs(d.toISOString())).toBe(d.getTime())
  })

  it('returns 0 for undefined, null, garbage', () => {
    expect(toEpochMs(undefined)).toBe(0)
    expect(toEpochMs(null)).toBe(0)
    expect(toEpochMs('nope')).toBe(0)
  })
})
