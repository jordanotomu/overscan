import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

export type MenuEntry =
  | { label: string; run: () => void; keys?: string; disabled?: boolean; checked?: boolean }
  | 'separator';

interface MenuProps {
  label: ReactNode;
  entries: MenuEntry[];
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Set when the menu is part of a menu bar: hovering switches to it once another is open. */
  onHover?: (() => void) | undefined;
  onSideways?: ((direction: 1 | -1) => void) | undefined;
  align?: 'left' | 'right';
}

/** A text button that opens a list of commands. Arrow keys, Home, End, Enter and Escape work. */
export function Menu({ label, entries, open, onOpen, onHover, onSideways, align = 'left' }: MenuProps) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const items = () => [...(list.current?.querySelectorAll<HTMLButtonElement>('button:not([aria-disabled="true"])') ?? [])];

  useEffect(() => {
    if (!open) return undefined;
    list.current?.querySelector<HTMLButtonElement>('button:not([aria-disabled="true"])')?.focus();
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) onOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open, onOpen]);

  const close = () => {
    onOpen(false);
    trigger.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        onOpen(true);
      }
      return;
    }
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => all[(i + all.length) % all.length]?.focus();
    const handlers: Record<string, () => void> = {
      ArrowDown: () => go(at + 1),
      ArrowUp: () => go(at - 1),
      Home: () => go(0),
      End: () => go(-1),
      Escape: close,
      Tab: () => onOpen(false),
      ArrowRight: () => onSideways?.(1),
      ArrowLeft: () => onSideways?.(-1),
    };
    e.stopPropagation();
    const handler = handlers[e.key];
    if (!handler) return;
    if (e.key !== 'Tab') e.preventDefault();
    handler();
  };

  return (
    <div className="menu" ref={root} onKeyDown={onKeyDown} onPointerEnter={onHover}>
      <button ref={trigger} type="button" className="text-button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => onOpen(!open)}>
        {label}
      </button>
      {open && (
        <div className={`menu-list ${align}`} role="menu" id={id} ref={list}>
          {entries.map((entry, i) =>
            entry === 'separator' ? (
              <div key={i} role="separator" className="menu-rule" />
            ) : (
              <button
                key={entry.label}
                type="button"
                role={entry.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                aria-checked={entry.checked}
                aria-disabled={entry.disabled}
                tabIndex={-1}
                onPointerMove={(e) => e.currentTarget.focus()}
                onClick={() => {
                  if (entry.disabled) return;
                  close();
                  entry.run();
                }}
              >
                <span className="menu-check">{entry.checked ? '✓' : ''}</span>
                <span>{entry.label}</span>
                {entry.keys && <kbd>{entry.keys}</kbd>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

/** A menu that keeps its own open state, for use outside a menu bar. */
export function MenuButton(props: Omit<MenuProps, 'open' | 'onOpen'>) {
  const [open, setOpen] = useState(false);
  return <Menu {...props} open={open} onOpen={setOpen} />;
}

/** A row of menus that behaves as one: sideways arrows and hovering move between them. */
export function MenuBar({ menus }: { menus: { label: string; entries: MenuEntry[] }[] }) {
  const [current, setCurrent] = useState<number | null>(null);
  return (
    <div className="menu-bar">
      {menus.map((menu, i) => (
        <Menu
          key={menu.label}
          {...menu}
          open={current === i}
          onOpen={(open) => setCurrent((was) => (open ? i : was === i ? null : was))}
          onHover={current !== null && current !== i ? () => setCurrent(i) : undefined}
          onSideways={(d) => setCurrent((i + d + menus.length) % menus.length)}
        />
      ))}
    </div>
  );
}
