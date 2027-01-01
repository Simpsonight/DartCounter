import type { Dart } from '~/core/game/types'

/** What the app says for a dart (German; numbers are left to the speech engine). */
export const dartToSpeech = (dart: Dart, uncertain = false): string => {
  let text: string
  if (dart.totalValue === 0) text = 'Daneben'
  else if (dart.score === 25) text = dart.multiplier === 2 ? 'Bullseye' : '25'
  else if (dart.multiplier === 3) text = `Triple ${dart.score}`
  else if (dart.multiplier === 2) text = `Doppel ${dart.score}`
  else text = String(dart.score)
  return uncertain ? `${text}, unsicher` : text
}
