import { FONT_FILES, setFontSource, stateAt, type ClipInput, type CompiledClip, type SceneInput } from '../../../src/core.ts';
import type { RenderJob } from '../../../src/studio/api.ts';
import { api, RequestError } from './api.ts';
import { clock } from './clock.ts';
import { evaluate, newScene, setIn, toSeconds, type Path } from './document.ts';
import { getState, setState, type Snapshot, type StudioState } from './store.ts';

const HISTORY = 200;
/** Edits with the same key this close together undo as one. */
const COALESCE_MS = 1200;

let lastEdit = { key: '', time: 0 };

/** Adopt a document: validate it, lay it out, and keep the old preview if that fails. */
function withDoc(doc: ClipInput, patch: Partial<StudioState> = {}): void {
  const { images } = { ...getState(), ...patch };
  const { clip, issues, warnings } = evaluate(doc, images);
  const selected = Math.min(patch.selected ?? getState().selected, doc.scenes.length - 1);
  setState({ ...patch, doc, issues, warnings, selected, ...(clip && { clip }) });
  if (clip) clock.configure({ total: clip.totalFrames, fps: clip.fps });
}

export interface EditOptions {
  /** Consecutive edits with one key become a single undo step. */
  key?: string;
  selected?: number;
  item?: number | null;
}

export function edit(change: (doc: ClipInput) => ClipInput, { key = '', selected, item }: EditOptions = {}): void {
  const { doc, selected: was, past } = getState();
  const next = change(doc);
  if (next === doc) return;
  const now = performance.now();
  const joined = key !== '' && key === lastEdit.key && now - lastEdit.time < COALESCE_MS;
  lastEdit = { key, time: now };
  withDoc(next, {
    ...(!joined && { past: [...past, { doc, selected: was }].slice(-HISTORY) }),
    future: [],
    ...(selected !== undefined && { selected }),
    ...(item !== undefined && { item }),
  });
}

function travel(from: 'past' | 'future', to: 'past' | 'future'): void {
  const state = getState();
  const entry = state[from][state[from].length - 1];
  if (!entry) return;
  const here: Snapshot = { doc: state.doc, selected: state.selected };
  lastEdit = { key: '', time: 0 };
  withDoc(entry.doc, { [from]: state[from].slice(0, -1), [to]: [...state[to], here], selected: entry.selected, item: null });
}

export const undo = (): void => travel('past', 'future');
export const redo = (): void => travel('future', 'past');

// ---------------------------------------------------------------- selection

export const sceneFrames = (clip: CompiledClip, index: number): { start: number; end: number } => {
  const entry = clip.timeline.entries[index];
  return { start: Math.round((entry?.start ?? 0) * clip.fps), end: Math.round((entry?.end ?? 0) * clip.fps) };
};

/** A frame that shows everything in a scene: its last one before the next scene starts to come in. */
export function posterFrame(clip: CompiledClip, index: number): number {
  const { start, end } = sceneFrames(clip, index);
  const next = clip.timeline.entries[index + 1]?.transition?.duration ?? 0;
  return Math.max(start, end - 1 - Math.round(next * clip.fps));
}

export const sceneAt = (clip: CompiledClip, frame: number): number => stateAt(clip.timeline, frame / clip.fps).incoming.entry.index;

/** Select a scene, and show it if the playhead is somewhere else. */
export function select(index: number, item: number | null = null): void {
  const { clip } = getState();
  setState({ selected: index, item });
  if (!clip || index < 0 || index >= clip.scenes.length || sceneAt(clip, clock.get().frame) === index) return;
  clock.stop();
  clock.seek(posterFrame(clip, index));
}

/** Move the playhead by hand. The selection follows, so the inspector matches what is on screen. */
export function scrub(frame: number): void {
  clock.seek(frame);
  const { clip, selected } = getState();
  if (!clip) return;
  const index = sceneAt(clip, clock.get().frame);
  if (index !== selected) setState({ selected: index, item: null });
}

export const step = (frames: number): void => {
  clock.stop();
  scrub(clock.get().frame + frames);
};

export function togglePlay(): void {
  clock.toggle();
  if (clock.get().rate === 0) scrub(clock.get().frame);
}

export function selectMessage(scene: number, index: number): void {
  const { clip } = getState();
  setState({ selected: scene, item: index });
  const compiled = clip?.scenes[scene];
  const at = compiled?.type === 'chat' ? compiled.layout.items[index]?.appearAt : undefined;
  if (!clip || at === undefined) return;
  clock.stop();
  clock.seek(sceneFrames(clip, scene).start + Math.round(at * clip.fps));
}

// ---------------------------------------------------------------- scenes

export function setField(scene: number, path: Path, value: unknown): void {
  edit((doc) => setIn(doc, ['scenes', scene, ...path], value), { key: `set:${scene}:${path.join('.')}` });
}

export const setClipField = (path: Path, value: unknown): void => edit((doc) => setIn(doc, path, value), { key: `clip:${path.join('.')}` });

export function replaceScene(index: number, scene: SceneInput, key?: string): void {
  edit((doc) => setIn(doc, ['scenes', index], scene), key === undefined ? {} : { key });
}

const insertAt = (doc: ClipInput, index: number, scene: SceneInput): ClipInput => ({ ...doc, scenes: doc.scenes.toSpliced(index, 0, scene) });

function reveal(index: number): void {
  const { clip } = getState();
  if (!clip || index >= clip.scenes.length) return;
  clock.stop();
  clock.seek(posterFrame(clip, index));
}

export function addScene(kind: Parameters<typeof newScene>[0]): void {
  const { doc, selected, images } = getState();
  const index = Math.max(0, selected) + (doc.scenes.length > 0 ? 1 : 0);
  edit((d) => insertAt(d, index, newScene(kind, d.scenes[index - 1], images)), { selected: index, item: null });
  reveal(index);
}

export function duplicateScene(index = getState().selected): void {
  const scene = getState().doc.scenes[index];
  if (!scene) return;
  const copy = structuredClone(scene);
  delete copy.id;
  edit((doc) => insertAt(doc, index + 1, copy), { selected: index + 1, item: null });
  reveal(index + 1);
}

export function removeScene(index = getState().selected): void {
  if (!getState().doc.scenes[index]) return;
  edit((doc) => ({ ...doc, scenes: doc.scenes.toSpliced(index, 1) }), { selected: Math.max(0, index - 1), item: null });
  const { selected } = getState();
  if (selected >= 0) reveal(selected);
}

/** Move a scene so that it ends up at position `to`. */
export function moveScene(from: number, to: number): void {
  const { doc } = getState();
  const scene = doc.scenes[from];
  if (!scene || to < 0 || to >= doc.scenes.length || from === to) return;
  edit((d) => ({ ...d, scenes: d.scenes.toSpliced(from, 1).toSpliced(to, 0, scene) }), { selected: to, item: null });
  reveal(to);
}

export function trimScene(index: number, frames: number, key = `trim:${index}`): void {
  const fps = getState().clip?.fps ?? 30;
  edit((doc) => setIn(doc, ['scenes', index, 'duration'], toSeconds(Math.max(1, Math.round(frames)), fps)), { key });
}

/** Make the selected scene longer or shorter by some frames. */
export function nudgeLength(frames: number): void {
  const { clip, selected } = getState();
  if (!clip?.scenes[selected]) return;
  const { start, end } = sceneFrames(clip, selected);
  trimScene(selected, end - start + frames);
}

// ---------------------------------------------------------------- disk

const asMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function loadFonts(): Promise<void> {
  const files = await Promise.all(
    Object.values(FONT_FILES).map(async (file) => {
      const res = await fetch(`/fonts/${file}`);
      if (!res.ok) throw new Error(`Could not load the font ${file}.`);
      return [file, await res.arrayBuffer()] as const;
    }),
  );
  const bytes = new Map(files);
  setFontSource((file) => {
    const font = bytes.get(file);
    if (!font) throw new Error(`font ${file} was not loaded`);
    return font;
  });
}

export async function load(): Promise<void> {
  setState({ status: 'loading', failure: undefined });
  try {
    const [project] = await Promise.all([api.project(), loadFonts()]);
    const { name, folder, images, doc, revision } = project;
    withDoc(doc, { status: 'ready', name, folder, images, revision, savedDoc: revision ? doc : null, past: [], future: [], selected: 0, item: null, notice: null });
    document.title = name;
    const { clip } = getState();
    if (clip) clock.seek(posterFrame(clip, 0));
  } catch (err) {
    setState({ status: 'failed', failure: asMessage(err) });
  }
}

/** Throw away local edits and read the file again. Keeps the selection. */
export async function reloadFromDisk(): Promise<void> {
  try {
    const { doc, revision, images } = await api.project();
    withDoc(doc, { revision, images, savedDoc: revision ? doc : null, past: [], future: [], item: null, notice: null });
  } catch (err) {
    const issue = err instanceof RequestError ? err.issues[0] : undefined;
    setState({ notice: { text: asMessage(err) + (issue ? `: ${issue.path} ${issue.message}` : '') } });
  }
}

export const isDirty = (s: StudioState): boolean => s.doc !== s.savedDoc;

export async function save(force = false): Promise<boolean> {
  const { doc, revision, issues, saving } = getState();
  if (saving || issues.length > 0) return false;
  setState({ saving: true });
  try {
    const { revision: next } = await api.save(doc, revision);
    setState({ saving: false, savedDoc: doc, revision: next, notice: null });
    return true;
  } catch (err) {
    setState({ saving: false });
    if (err instanceof RequestError && err.status === 409) {
      const onDisk = err.revision ?? '';
      if (force) {
        setState({ revision: onDisk });
        return save();
      }
      setState({
        notice: {
          text: `${getState().name} changed on disk after you opened it.`,
          actions: [
            { label: 'Load the file', run: () => void reloadFromDisk() },
            { label: 'Overwrite it', run: () => void save(true) },
          ],
        },
      });
    } else {
      setState({ notice: { text: `Not saved. ${asMessage(err)}` } });
    }
    return false;
  }
}

/** On returning to the window: pick up new pictures, and edits made to the file elsewhere. */
export async function refresh(): Promise<void> {
  const before = getState();
  if (before.status !== 'ready' || before.saving) return;
  try {
    const { doc, revision, images } = await api.project();
    const now = getState();
    if (now.doc !== before.doc || now.saving) return;
    const changed = revision !== now.revision && revision !== '';
    if (changed && !isDirty(now)) withDoc(doc, { revision, images, savedDoc: doc, past: [], future: [], item: null });
    else if (JSON.stringify(images) !== JSON.stringify(now.images)) withDoc(now.doc, { images });
  } catch {
    // Saving will say so if the server is really gone.
  }
}

// ---------------------------------------------------------------- render

const RUNNING: ReadonlySet<RenderJob['status']> = new Set(['queued', 'running']);
export const isRendering = (job: RenderJob | null): boolean => job !== null && RUNNING.has(job.status);

/** Save, then have the server render the saved file, so the MP4 matches what the CLI would make. */
export async function render(): Promise<void> {
  const state = getState();
  if (isRendering(state.job) || state.issues.length > 0) return;
  if (isDirty(state) && !(await save())) return;
  try {
    let job = await api.startRender();
    setState({ job });
    while (RUNNING.has(job.status)) {
      await new Promise((r) => setTimeout(r, 150));
      job = await api.renderStatus(job.id);
      setState({ job });
    }
    if (job.status === 'cancelled') setState({ job: null });
  } catch (err) {
    setState({ job: null, notice: { text: `The render stopped. ${asMessage(err)}` } });
  }
}

export async function cancelRender(): Promise<void> {
  const { job } = getState();
  if (job && isRendering(job)) await api.cancelRender(job.id).catch(() => undefined);
}

