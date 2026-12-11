/**
 * Search folding: lower case, no accents, so "tieng viet" finds "Tiếng Việt"
 * and "cafe" finds "café". đ is not a combining mark, so it is mapped by hand.
 */
export function fold(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
}
