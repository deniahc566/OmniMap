/**
 * Ids for topics and maps. URL- and filename-safe, no lookalike characters.
 * Uses Web Crypto, which browsers and Node 20+ both have, so the server can
 * share this model without npm packages.
 */

const ALPHABET = '23456789abcdefghijkmnpqrstuvwxyz'

function randomId(length) {
  const bytes = new Uint8Array(length)
  globalThis.crypto.getRandomValues(bytes)
  let out = ''
  // 256 is a multiple of 32, so taking the low five bits is unbiased.
  for (const byte of bytes) out += ALPHABET[byte & 31]
  return out
}

export const newId = () => randomId(10)
export const newDocId = () => randomId(14)
