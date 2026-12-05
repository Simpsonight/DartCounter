import { describe, it, expect } from 'vitest'
import { createBotPlayer, isBotPlayerId, getBotDifficultyFromId, BOT_CONFIGS } from '~/types/bot'

describe('createBotPlayer', () => {
  it('builds a bot player with the configured name and a parseable id', () => {
    const bot = createBotPlayer('pro')
    expect(bot.isBot).toBe(true)
    expect(bot.botDifficulty).toBe('pro')
    expect(bot.name).toBe(BOT_CONFIGS.pro.name)
    expect(isBotPlayerId(bot.id)).toBe(true)
    expect(getBotDifficultyFromId(bot.id)).toBe('pro')
  })

  it('gives every bot a distinct id', () => {
    expect(createBotPlayer('easy').id).not.toBe(createBotPlayer('easy').id)
  })
})
