import { customAlphabet } from 'nanoid'

// URL- and filename-safe, no lookalike characters.
const alphabet = '23456789abcdefghijkmnpqrstuvwxyz'

export const newId = customAlphabet(alphabet, 10)
export const newDocId = customAlphabet(alphabet, 14)