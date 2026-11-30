const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export type IdPrefix = 'dec' | 'note' | 'evt' | 'rev' | 'prj';

/** Prefix + 12 random base62 characters, e.g. `dec_4fQz81LmA0bX`. Works in Node and browsers. */
export function newId(prefix: IdPrefix): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  // 248 = 62 * 4: values at or above it would bias the modulo, so they are redrawn.
  for (let i = 0; i < bytes.length; i++) {
    let b = bytes[i] as number;
    while (b >= 248) {
      const one = new Uint8Array(1);
      globalThis.crypto.getRandomValues(one);
      b = one[0] as number;
    }
    out += ALPHABET[b % 62];
  }
  return `${prefix}_${out}`;
}
