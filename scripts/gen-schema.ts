/**
 * Writes schema/clip.schema.json from the zod schema, so editors can offer
 * autocomplete and inline errors for scene files ("$schema" key).
 * Run: node scripts/gen-schema.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { ClipDocument } from '../src/scene/schema.ts';

const schema = z.toJSONSchema(ClipDocument, { io: 'input', unrepresentable: 'any' });
const out = new URL('../schema/clip.schema.json', import.meta.url);
mkdirSync(new URL('.', out), { recursive: true });
writeFileSync(out, JSON.stringify({ title: 'clipforge scene', ...schema }, null, 2) + '\n');
console.log('wrote schema/clip.schema.json');
