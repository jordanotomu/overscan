import { readFile } from 'node:fs/promises';
import type { z } from 'zod';
import { ClipDocument, type Clip } from './schema.ts';

export interface ValidationIssue {
  /** JSON path like `scenes[1].messages[0].from`. */
  path: string;
  message: string;
}

export class SceneValidationError extends Error {
  readonly issues: ValidationIssue[];
  constructor(issues: ValidationIssue[], source?: string) {
    const where = source ? ` in ${source}` : '';
    const lines = issues.map((i) => `  - ${i.path || '(root)'}: ${i.message}`);
    super(`Invalid scene${where}:\n${lines.join('\n')}`);
    this.name = 'SceneValidationError';
    this.issues = issues;
  }
}

export function formatPath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const seg of path) {
    if (typeof seg === 'number') out += `[${seg}]`;
    else out += out ? `.${String(seg)}` : String(seg);
  }
  return out;
}

/**
 * Flatten zod issues into path + message pairs. For a failed union (e.g. a
 * chat item that is neither a valid message nor a valid timestamp) zod only
 * says "Invalid input"; instead we report the branch that came closest, which
 * usually names the actual typo.
 */
function flatten(issues: readonly z.core.$ZodIssue[], prefix: readonly PropertyKey[] = []): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const issue of issues) {
    const path = [...prefix, ...issue.path];
    if (issue.code === 'invalid_union' && issue.errors.length > 0) {
      const best = issue.errors.reduce((a, b) => (b.length < a.length ? b : a));
      out.push(...flatten(best, path));
    } else {
      out.push({ path: formatPath(path), message: issue.message });
    }
  }
  return out;
}

function toIssues(error: z.ZodError): ValidationIssue[] {
  return flatten(error.issues);
}

export type ValidationResult =
  | { ok: true; clip: Clip }
  | { ok: false; issues: ValidationIssue[] };

/** Validate an already-parsed JSON value. Never throws. */
export function validateClip(input: unknown): ValidationResult {
  const result = ClipDocument.safeParse(input);
  return result.success ? { ok: true, clip: result.data } : { ok: false, issues: toIssues(result.error) };
}

/** Validate and apply defaults, throwing SceneValidationError on failure. */
export function parseClip(input: unknown, source?: string): Clip {
  const result = validateClip(input);
  if (!result.ok) throw new SceneValidationError(result.issues, source);
  return result.clip;
}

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
