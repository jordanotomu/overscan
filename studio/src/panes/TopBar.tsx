import { useMemo } from 'react';
import {
  cancelRender,
  duplicateScene,
  isDirty,
  isRendering,
  moveScene,
  redo,
  reloadFromDisk,
  removeScene,
  render,
  save,
  select,
  undo,
} from '../state/actions.ts';
import { setState, useStudio } from '../state/store.ts';
import { MenuBar, type MenuEntry } from '../ui/Menu.tsx';
import { focusProblem } from '../ui/focus.ts';
import { showShortcuts } from './Shortcuts.tsx';
import { useAddEntries } from './SceneList.tsx';

const mac = navigator.platform.startsWith('Mac');
const cmd = (key: string, shift = false) => (mac ? `${shift ? '⇧' : ''}⌘${key}` : `Ctrl+${shift ? 'Shift+' : ''}${key}`);

function useMenus(): { label: string; entries: MenuEntry[] }[] {
  const canUndo = useStudio((s) => s.past.length > 0);
  const canRedo = useStudio((s) => s.future.length > 0);
  const dirty = useStudio(isDirty);
  const blocked = useStudio((s) => s.issues.length > 0);
  const selected = useStudio((s) => s.selected);
  const count = useStudio((s) => s.doc.scenes.length);
  const guides = useStudio((s) => s.guides);
  const zoom = useStudio((s) => s.zoom);
  const timelineZoom = useStudio((s) => s.timelineZoom);
  const rendering = useStudio((s) => isRendering(s.job));
  const add = useAddEntries();
  const none = selected < 0 || count === 0;

  return useMemo(
    () => [
      {
        label: 'File',
        entries: [
          { label: 'Save', keys: cmd('S'), run: () => void save(), disabled: !dirty || blocked },
          { label: 'Reload from disk', run: () => void reloadFromDisk() },
          'separator',
          { label: 'Render MP4', run: () => void render(), disabled: blocked || rendering },
        ],
      },
      {
        label: 'Edit',
        entries: [
          { label: 'Undo', keys: cmd('Z'), run: undo, disabled: !canUndo },
          { label: 'Redo', keys: cmd('Z', true), run: redo, disabled: !canRedo },
          'separator',
          { label: 'Clip settings', run: () => select(-1) },
        ],
      },
      {
        label: 'Scene',
        entries: [
          ...add.map((entry) => (entry === 'separator' ? entry : { ...entry, label: `Add ${entry.label.charAt(0).toLowerCase()}${entry.label.slice(1)}` })),
          'separator',
          { label: 'Duplicate', keys: cmd('D'), run: () => duplicateScene(), disabled: none },
          { label: 'Move earlier', keys: mac ? '⌥↑' : 'Alt+↑', run: () => moveScene(selected, selected - 1), disabled: none || selected === 0 },
          { label: 'Move later', keys: mac ? '⌥↓' : 'Alt+↓', run: () => moveScene(selected, selected + 1), disabled: none || selected === count - 1 },
          'separator',
          { label: 'Delete', keys: mac ? '⌫' : 'Del', run: () => removeScene(), disabled: none },
        ],
      },
      {
        label: 'View',
        entries: [
          { label: 'Safe area', keys: 'G', checked: guides, run: () => setState({ guides: !guides }) },
          'separator',
          { label: 'Fit preview', checked: zoom === 0, run: () => setState({ zoom: 0 }) },
          { label: 'Preview at 50%', checked: zoom === 0.5, run: () => setState({ zoom: 0.5 }) },
          { label: 'Preview at 100%', checked: zoom === 1, run: () => setState({ zoom: 1 }) },
          'separator',
          { label: 'Enlarge timeline', keys: '+', run: () => setState({ timelineZoom: Math.min(16, timelineZoom * 2) }), disabled: timelineZoom >= 16 },
          { label: 'Shrink timeline', keys: '−', run: () => setState({ timelineZoom: Math.max(1, timelineZoom / 2) }), disabled: timelineZoom <= 1 },
          'separator',
          { label: 'Keyboard shortcuts', keys: '?', run: showShortcuts },
        ],
      },
    ],
    [add, blocked, canRedo, canUndo, count, dirty, guides, none, rendering, selected, timelineZoom, zoom],
  );
}

/** Problems if there are any, otherwise whether the file on disk is up to date. */
function SaveState() {
  const issues = useStudio((s) => s.issues);
  const dirty = useStudio(isDirty);
  const saving = useStudio((s) => s.saving);
  if (issues.length > 0) {
    return (
      <button type="button" className="text-button notice-text" onClick={() => focusProblem(issues[0]?.path ?? '')}>
        {issues.length === 1 ? '1 problem' : `${issues.length} problems`}
      </button>
    );
  }
  if (saving) return <span className="dim">Saving</span>;
  if (!dirty) return <span className="dim">Saved</span>;
  return (
    <button type="button" className="text-button" onClick={() => void save()}>
      Save
    </button>
  );
}

function RenderControl() {
  const job = useStudio((s) => s.job);
  const blocked = useStudio((s) => s.issues.length > 0);
  if (job && isRendering(job)) {
    return (
      <div className="render">
        <progress aria-label="Render progress" max={Math.max(1, job.total)} value={job.frame} />
        <span className="mono render-count">
          {job.frame} of {job.total || '…'}
        </span>
        <button type="button" className="button" onClick={() => void cancelRender()}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className="render">
      {job?.status === 'done' && (
        <a className="text-button" href={`/api/render/${job.id}/output`} target="_blank" rel="noreferrer">
          Open {job.output}
        </a>
      )}
      {job?.status === 'failed' && <span className="notice-text render-error">{`Render failed: ${job.error ?? 'unknown error'}`}</span>}
      <button type="button" className="button" disabled={blocked} onClick={() => void render()}>
        Render MP4
      </button>
    </div>
  );
}

export function TopBar() {
  const name = useStudio((s) => s.name);
  const folder = useStudio((s) => s.folder);
  return (
    <header className="top">
      <h1 title={`${folder}/${name}`}>{name}</h1>
      <MenuBar menus={useMenus()} />
      <div className="top-end">
        <SaveState />
        <RenderControl />
      </div>
    </header>
  );
}

export function NoticeBar() {
  const notice = useStudio((s) => s.notice);
  return (
    <div role="status" className="notice-slot">
      {notice && (
        <div className="notice">
          <span>{notice.text}</span>
          {notice.actions?.map((action) => (
            <button key={action.label} type="button" className="text-button" onClick={action.run}>
              {action.label}
            </button>
          ))}
          <button type="button" className="text-button" onClick={() => setState({ notice: null })}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
