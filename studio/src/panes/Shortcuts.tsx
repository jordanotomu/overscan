const mod = navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl+';

const KEYS: [string, string][] = [
  ['Space', 'Play or pause'],
  ['J, K, L', 'Play backwards, stop, play forwards. Press again for double speed'],
  ['← →', 'One frame. With Shift, ten'],
  ['↑ ↓', 'Previous or next scene'],
  ['Home, End', 'Start or end of the clip'],
  ['[ ]', 'Scene one frame shorter or longer. With Shift, ten'],
  ['Alt ↑ ↓', 'Move the scene earlier or later'],
  ['Delete', 'Delete the scene'],
  [`${mod}D`, 'Duplicate the scene'],
  [`${mod}Z`, 'Undo. With Shift, redo'],
  [`${mod}S`, 'Save'],
  ['G', 'Show or hide the safe area'],
  ['+ −', 'Enlarge or shrink the timeline'],
];

const ID = 'shortcuts';
export const showShortcuts = (): void => (document.getElementById(ID) as HTMLDialogElement | null)?.showModal();

export function Shortcuts() {
  return (
    <dialog id={ID} className="dialog" aria-labelledby={`${ID}-title`}>
      <header className="pane-head">
        <h2 id={`${ID}-title`}>Keyboard shortcuts</h2>
        <form method="dialog">
          <button className="text-button">Close</button>
        </form>
      </header>
      <dl>
        {KEYS.map(([keys, what]) => (
          <div key={keys}>
            <dt>{keys}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </dialog>
  );
}
