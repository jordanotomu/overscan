import { useSyncExternalStore } from 'react';
import type { ClipInput, CompiledClip, ValidationIssue } from '../../../src/core.ts';
import type { ProjectData, ProjectImage, RenderJob } from '../../../src/studio/api.ts';

export interface Snapshot {
  doc: ClipInput;
  selected: number;
}

export type ChartPart = 'camera' | 'captions';

export interface Notice {
  text: string;
  actions?: { label: string; run: () => void }[];
}

export interface StudioState {
  status: 'loading' | 'ready' | 'failed';
  failure?: string | undefined;
  name: string;
  folder: string;
  images: ProjectImage[];
  data: ProjectData[];

  doc: ClipInput;
  /** The document as it is on disk. Compared by identity to tell whether there is anything to save. */
  savedDoc: ClipInput | null;
  revision: string;
  saving: boolean;
  past: Snapshot[];
  future: Snapshot[];

  /** Last version of the document that could be laid out. The preview keeps showing it while a field is invalid. */
  clip: CompiledClip | null;
  issues: ValidationIssue[];
  warnings: ValidationIssue[];

  /** Selected scene, or -1 for the clip's own settings. */
  selected: number;
  /** Selected message, row, camera move or caption inside the scene. */
  item: number | null;
  /** Which of a chart's two lists `item` counts in. */
  part: ChartPart | null;

  guides: boolean;
  /** Preview scale; 0 fits the window. */
  zoom: number;
  /** Timeline magnification; 1 fits the whole clip. */
  timelineZoom: number;

  job: RenderJob | null;
  notice: Notice | null;
}

const EMPTY: ClipInput = { scenes: [] };

let state: StudioState = {
  status: 'loading',
  name: '',
  folder: '',
  images: [],
  data: [],
  doc: EMPTY,
  savedDoc: null,
  revision: '',
  saving: false,
  past: [],
  future: [],
  clip: null,
  issues: [],
  warnings: [],
  selected: 0,
  item: null,
  part: null,
  guides: true,
  zoom: 0,
  timelineZoom: 1,
  job: null,
  notice: null,
};

const listeners = new Set<() => void>();

export const getState = (): StudioState => state;

export function setState(patch: Partial<StudioState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Read part of the state; re-renders only when that part changes. The selector must return a stable value. */
export const useStudio = <T,>(select: (s: StudioState) => T): T => useSyncExternalStore(subscribe, () => select(state));
