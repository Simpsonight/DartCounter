import { describe, it, expect } from 'vitest'
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, generateRoomCode, normalizeRoomCode, isValidRoomCode } from '~/utils/roomCode'

describe('room codes', () => {
  it('alphabet has no ambiguous characters', () => {
    for (const c of '0O1I') expect(ROOM_CODE_ALPHABET.includes(c)).toBe(false)
  })

  it('generates 6 characters from the alphabet', () => {
    const code = generateRoomCode()
    expect(code).toHaveLength(ROOM_CODE_LENGTH)
    for (const c of code) expect(ROOM_CODE_ALPHABET.includes(c)).toBe(true)
  })

  it('is deterministic for a given rng', () => {
    expect(generateRoomCode(() => 0)).toBe('AAAAAA')
    expect(generateRoomCode(() => 0.999999)).toBe('999999')
  })

  it('normalizes user input', () => {
    expect(normalizeRoomCode(' ab-c d12 ')).toBe('ABCD12')
  })

  it('validates codes', () => {
    expect(isValidRoomCode('ABCD23')).toBe(true)
    expect(isValidRoomCode('ABCD10')).toBe(false) // 0 and 1 are not in the alphabet
    expect(isValidRoomCode('ABCDE')).toBe(false)
    expect(isValidRoomCode('abcd12')).toBe(false) // must be normalized first
  })
})
