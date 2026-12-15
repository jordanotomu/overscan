import { readFile } from 'node:fs/promises';
import type { Clip } from '../scene/schema.ts';
import { parseClip, SceneValidationError } from '../scene/validate.ts';

/** Read, JSON-parse and validate a scene file. */
export async function loadClipFile(file: string): Promise<Clip> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    throw new SceneValidationError([{ path: '', message: `cannot read file (${(err as NodeJS.ErrnoException).code ?? 'error'})` }], file);
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new SceneValidationError([{ path: '', message: `not valid JSON (${(err as Error).message})` }], file);
  }
  return parseClip(json, file);
}
