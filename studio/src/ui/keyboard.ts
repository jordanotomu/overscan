import { duplicateScene, moveScene, nudgeLength, redo, removePart, removeScene, save, scrub, select, step, togglePlay, undo } from '../state/actions.ts';
import { clock } from '../state/clock.ts';
import { getState, setState } from '../state/store.ts';
import { showShortcuts } from '../panes/Shortcuts.tsx';

const MAX_RATE = 8;

/** J and L: start at normal speed, double on each further press, change direction at once. */
function shuttle(direction: 1 | -1): void {
  const { rate } = clock.get();
  clock.play(Math.sign(rate) === direction ? Math.max(-MAX_RATE, Math.min(MAX_RATE, rate * 2)) : direction);
}

const typing = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && el.matches('textarea, select, input:not([type="color"]):not([type="range"]), [role="radio"]');

/** Returns true if the key did something. */
function handle(e: KeyboardEvent): boolean {
  const mod = e.metaKey || e.ctrlKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  if (mod) {
    if (key === 's') void save();
    else if (key === 'z' && typing(e.target) && document.activeElement?.closest('.json')) return false;
    else if (key === 'z') (e.shiftKey ? redo : undo)();
    else if (key === 'y') redo();
    else if (key === 'd') duplicateScene();
    else return false;
    return true;
  }
  if (typing(e.target)) return false;

  const { selected, item, doc, guides, timelineZoom } = getState();
  if (e.altKey) {
    if (key === 'ArrowUp') moveScene(selected, selected - 1);
    else if (key === 'ArrowDown') moveScene(selected, selected + 1);
    else return false;
    return true;
  }
  const by = e.shiftKey ? 10 : 1;
  switch (key) {
    case ' ':
      // Space on a focused button presses the button.
      if (e.target instanceof HTMLElement && e.target.closest('button:not(.scene):not(.clip), a')) return false;
      togglePlay();
      return true;
    case 'j':
      shuttle(-1);
      return true;
    case 'k':
      clock.stop();
      scrub(clock.get().frame);
      return true;
    case 'l':
      shuttle(1);
      return true;
    case 'ArrowLeft':
      step(-by);
      return true;
    case 'ArrowRight':
      step(by);
      return true;
    case 'ArrowUp':
      select(Math.max(0, selected - 1));
      return true;
    case 'ArrowDown':
      select(Math.min(doc.scenes.length - 1, selected + 1));
      return true;
    case 'Home':
      clock.stop();
      scrub(0);
      return true;
    case 'End':
      clock.stop();
      scrub(Infinity);
      return true;
    case '[':
    case '{':
      nudgeLength(-by);
      return true;
    case ']':
    case '}':
      nudgeLength(by);
      return true;
    case 'Backspace':
    case 'Delete':
      // With part of a chart selected, that is what Delete means.
      if (item !== null && doc.scenes[selected]?.type === 'chart') removePart();
      else removeScene();
      return true;
    case 'g':
      setState({ guides: !guides });
      return true;
    case '+':
    case '=':
      setState({ timelineZoom: Math.min(16, timelineZoom * 2) });
      return true;
    case '-':
      setState({ timelineZoom: Math.max(1, timelineZoom / 2) });
      return true;
    case '?':
      showShortcuts();
      return true;
    default:
      return false;
  }
}

export function installShortcuts(): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || getState().status !== 'ready' || document.querySelector('dialog[open]')) return;
    if (handle(e)) e.preventDefault();
  };
  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
