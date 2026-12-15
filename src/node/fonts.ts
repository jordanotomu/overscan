import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FONT_FILES, setFontSource } from '../text/fonts.ts';

export const FONT_DIR = fileURLToPath(new URL('../../assets/fonts/', import.meta.url));

let digest: string | undefined;
/** Hash of the bundled font bytes; part of every frame cache key. */
export function fontDigest(): string {
  if (digest) return digest;
  const h = createHash('sha256');
  for (const file of Object.values(FONT_FILES)) h.update(readFileSync(FONT_DIR + file));
  digest = h.digest('hex').slice(0, 16);
  return digest;
}

setFontSource((file) => {
  const buf = readFileSync(FONT_DIR + file);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});
