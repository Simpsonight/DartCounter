import { describe, it, expect } from 'vitest'
import { dartToSpeech } from '~/utils/dartSpeech'
import { makeDart } from '~/core/vision/board'

describe('dartToSpeech', () => {
  it('names singles, doubles, triples, bull and misses', () => {
    expect(dartToSpeech(makeDart(20, 1))).toBe('20')
    expect(dartToSpeech(makeDart(16, 2))).toBe('Doppel 16')
    expect(dartToSpeech(makeDart(20, 3))).toBe('Triple 20')
    expect(dartToSpeech(makeDart(25, 1))).toBe('25')
    expect(dartToSpeech(makeDart(25, 2))).toBe('Bullseye')
    expect(dartToSpeech(makeDart(0, 1))).toBe('Daneben')
  })

  it('adds a hint for uncertain darts', () => {
    expect(dartToSpeech(makeDart(20, 3), true)).toBe('Triple 20, unsicher')
  })
})
