import { describe, it, expect } from 'vitest'
import { crc32, unzipStore, zipStore } from '~/utils/zipStore'

const concat = (parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

describe('zipStore', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('round-trips entries', () => {
    const entries = [
      { name: 'session.json', data: new TextEncoder().encode('{"ok":true}') },
      { name: 'frames/0001.png', data: new Uint8Array([1, 2, 3, 250, 0]) },
    ]
    const file = concat(zipStore(entries))
    const back = unzipStore(file)
    expect(back.map(e => e.name)).toEqual(['session.json', 'frames/0001.png'])
    expect(new TextDecoder().decode(back[0]!.data)).toBe('{"ok":true}')
    expect(Array.from(back[1]!.data)).toEqual([1, 2, 3, 250, 0])
    // End-of-central-directory record announces both entries
    expect(new DataView(file.buffer).getUint16(file.length - 22 + 10, true)).toBe(2)
  })
})
