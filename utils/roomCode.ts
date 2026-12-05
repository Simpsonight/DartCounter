/** Room codes for online play: short, shareable, no 0/O or 1/I look-alikes. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const ROOM_CODE_LENGTH = 6

export const generateRoomCode = (rng: () => number = Math.random): string => {
  let code = ''
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(rng() * ROOM_CODE_ALPHABET.length)]
  }
  return code
}

/** Upper-case the user's input and drop spaces and dashes. */
export const normalizeRoomCode = (input: string): string => input.replace(/[\s-]/g, '').toUpperCase()

export const isValidRoomCode = (code: string): boolean =>
  code.length === ROOM_CODE_LENGTH && [...code].every(c => ROOM_CODE_ALPHABET.includes(c))
