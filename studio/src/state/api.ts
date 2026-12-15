import type { ClipInput, ValidationIssue } from '../../../src/core.ts';
import type { ApiError, Project, RenderJob, SaveResult } from '../../../src/studio/api.ts';

export class RequestError extends Error {
  readonly status: number;
  readonly issues: ValidationIssue[];
  readonly revision: string | undefined;
  constructor(status: number, body: ApiError) {
    super(body.error);
    this.status = status;
    this.issues = body.issues ?? [];
    this.revision = body.revision;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new RequestError(0, { error: 'The studio server isn’t answering. Check that it is still running in your terminal.' });
  }
  const json = (await res.json().catch(() => ({ error: `The server answered with status ${res.status}.` }))) as unknown;
  if (!res.ok) throw new RequestError(res.status, json as ApiError);
  return json as T;
}

export const api = {
  project: () => call<Project>('GET', '/api/project'),
  save: (doc: ClipInput, base: string) => call<SaveResult>('PUT', '/api/project', { doc, base }),
  startRender: () => call<RenderJob>('POST', '/api/render', {}),
  renderStatus: (id: string) => call<RenderJob>('GET', `/api/render/${id}`),
  cancelRender: (id: string) => call<RenderJob>('DELETE', `/api/render/${id}`),
};
