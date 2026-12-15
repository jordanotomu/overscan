import { select } from '../state/actions.ts';
import { getState, setState } from '../state/store.ts';

/** Select the scene a validation message is about and put the cursor in the field. */
export function focusProblem(path: string): void {
  const scene = /^scenes\[(\d+)\]/.exec(path);
  const target = scene ? Number(scene[1]) : -1;
  if (getState().selected !== target) select(target);
  const item = /^scenes\[\d+\]\.(?:messages|rows)\[(\d+)\]/.exec(path);
  if (item) setState({ item: Number(item[1]) });
  // The inspector has to draw the scene first.
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(`[data-path="${path}"] :is(input, textarea, select, button)`)?.focus();
  });
}
