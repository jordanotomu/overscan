/** The messages exchanged between the studio page and its local server. */
import type { ClipInput } from '../scene/schema.ts';
import type { ValidationIssue } from '../scene/validate.ts';

export interface ProjectImage {
  /** Path relative to the scene file, as written in `src`. */
  src: string;
  width: number;
  height: number;
  /** Changes when the file does. */
  version: string;
}

export interface ProjectData {
  /** Path relative to the scene file, as written in `data`. */
  src: string;
  text: string;
}

export interface Project {
  /** File name of the scene file. */
  name: string;
  /** Folder it lives in, for display. */
  folder: string;
  doc: ClipInput;
  /** Hash of the file on disk, or "" if it hasn't been saved yet. */
  revision: string;
  images: ProjectImage[];
  /** CSV and JSON files a chart can use. */
  data: ProjectData[];
}

export interface SaveRequest {
  doc: ClipInput;
  /** The revision the edits started from. A mismatch means someone else changed the file. */
  base: string;
}

export interface SaveResult {
  revision: string;
}

export interface RenderJob {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
  frame: number;
  total: number;
  /** File name of the MP4, next to the scene file. */
  output: string;
  seconds?: number;
  error?: string;
}

export interface ApiError {
  error: string;
  issues?: ValidationIssue[];
  /** On a save conflict: the revision that is on disk now. */
  revision?: string;
}
