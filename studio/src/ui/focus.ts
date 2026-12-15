import { select } from '../state/actions.ts';
import { getState, setState } from '../state/store.ts';

/** Scroll the inspector to one of the selected scene's fields, without taking the keyboard. */
export function showField(at: string | undefined): void {
  if (!at) return;
  const path = `scenes[${getState().selected}].${at}`;
  requestAnimationFrame(() => document.querySelector(`[data-path="${path}"]`)?.scrollIntoView({ block: 'nearest' }));
}

/** Select the scene a validation message is about and put the cursor in the field. */
export function focusProblem(path: string): void {
  const scene = /^scenes\[(\d+)\]/.exec(path);
  const target = scene ? Number(scene[1]) : -1;
  if (getState().selected !== target) select(target);
  const item = /^scenes\[\d+\]\.(?:messages|rows)\[(\d+)\]/.exec(path);
  if (item) setState({ item: Number(item[1]) });
  const part = /^scenes\[\d+\]\.(camera|captions)\[(\d+)\]/.exec(path);
  if (part) setState({ part: part[1] as 'camera' | 'captions', item: Number(part[2]) });
  // The inspector has to draw the scene first.
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-path="${path}"] :is(input, textarea, select, button)`)?.focus();
  });
}
