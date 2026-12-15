import { useEffect, useRef, type ReactNode } from 'react';
import type { SceneInput } from '../../../src/core.ts';
import { edit, selectMessage } from '../state/actions.ts';
import { setIn, toSeconds } from '../state/document.ts';
import { setState, useStudio } from '../state/store.ts';
import { FieldRow, Group, NumberField, SelectField, TextField } from '../ui/fields.tsx';

type Chat = Extract<SceneInput, { type: 'chat' }>;
type List = Extract<SceneInput, { type: 'list' }>;
type Message = Chat['messages'][number];

/** Change the messages or rows of the selected scene. Structural edits are one undo step each. */
function useItems<T>(key: 'messages' | 'rows') {
  const scene = useStudio((s) => s.selected);
  return (change: (items: T[]) => T[], item: number | null) =>
    edit((doc) => setIn(doc, ['scenes', scene, key], change((doc.scenes[scene] as unknown as Record<string, T[]>)[key] ?? [])), { item });
}

const swap = <T,>(items: T[], i: number, j: number): T[] => {
  const [a, b] = [items[i], items[j]];
  return a === undefined || b === undefined ? items : items.with(i, b).with(j, a);
};

export interface ItemProps {
  index: number;
  count: number;
  open: boolean;
  label: string;
  onOpen: () => void;
  /** Missing where the order follows from the times. */
  onMove?: (by: 1 | -1) => void;
  onRemove: () => void;
  children: ReactNode;
}

/** One message, row, camera move or caption. Its buttons show while it is selected. */
export function Item({ index, count, open, label, onOpen, onMove, onRemove, children }: ItemProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  return (
    <div className={`item${open ? ' open' : ''}`} role="group" aria-label={label} ref={ref} onFocus={() => !open && onOpen()}>
      {children}
      {open && (
        <div className="item-actions">
          {onMove && (
            <>
              <button type="button" className="text-button" disabled={index === 0} onClick={() => onMove(-1)}>
                Up
              </button>
              <button type="button" className="text-button" disabled={index === count - 1} onClick={() => onMove(1)}>
                Down
              </button>
            </>
          )}
          <button type="button" className="text-button" disabled={count === 1} onClick={onRemove}>
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

const TIME = '#time';

export function MessagesGroup({ scene, fps }: { scene: Chat; fps: number }) {
  const index = useStudio((s) => s.selected);
  const item = useStudio((s) => s.item);
  const change = useItems<Message>('messages');
  const set = (i: number, path: (string | number)[], value: unknown) =>
    edit((doc) => setIn(doc, ['scenes', index, 'messages', i, ...path], value), { key: `message:${index}:${i}:${path.join('.')}` });
  const count = scene.messages.length;
  const last = scene.messages[count - 1];

  return (
    <Group
      title="Messages"
      action={
        <span className="group-actions">
          <button type="button" className="text-button" onClick={() => change((m) => [...m, { timestamp: 'Later' }], count)}>
            Add time
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => change((m) => [...m, { from: last && 'from' in last && last.from === 'me' ? 'them' : 'me', text: 'New message' }], count)}
          >
            Add message
          </button>
        </span>
      }
    >
      {scene.messages.map((message, i) => {
        const open = item === i;
        const at = `messages[${i}]`;
        const text = 'from' in message;
        return (
          <Item
            key={i}
            index={i}
            count={count}
            open={open}
            label={`Message ${i + 1}`}
            onOpen={() => selectMessage(index, i)}
            onMove={(by) => change((m) => swap(m, i, i + by), i + by)}
            onRemove={() => change((m) => m.toSpliced(i, 1), Math.max(0, i - 1))}
          >
            <SelectField
              label="From"
              at={`${at}.from`}
              value={text ? message.from : TIME}
              options={[['them', scene.contact.name || 'Them'], ['me', (scene.me ?? 'Me') || 'You'], [TIME, 'Time']]}
              onChange={(v) =>
                change(
                  (m) => m.with(i, v === TIME ? { timestamp: text ? message.text.slice(0, 60) : message.timestamp } : text ? { ...message, from: v } : { from: v, text: message.timestamp }),
                  i,
                )
              }
            />
            <TextField label={text ? 'Says' : 'Reads'} at={text ? `${at}.text` : `${at}.timestamp`} multiline={text} value={text ? message.text : message.timestamp} onChange={(v) => set(i, [text ? 'text' : 'timestamp'], v ?? '')} />
            {open && (
              <NumberField label="Waits" at={`${at}.delay`} optional placeholder="Auto" value={message.delay === undefined ? undefined : Math.round(message.delay * fps)} unit="f" per={fps} onChange={(v) => set(i, ['delay'], v === undefined ? undefined : toSeconds(v, fps))} />
            )}
            {open && text && (
              <>
                <NumberField label="Types for" at={`${at}.typing`} optional placeholder={scene.skin === 'phone' ? 'Auto' : '0'} value={message.typing === undefined ? undefined : Math.round(message.typing * fps)} unit="f" per={fps} onChange={(v) => set(i, ['typing'], v === undefined ? undefined : toSeconds(v, fps))} />
                <TextField label="Receipt" at={`${at}.receipt`} placeholder="None" value={message.receipt} onChange={(v) => set(i, ['receipt'], v)} />
                {scene.skin !== 'phone' && <TextField label="Name" at={`${at}.name`} placeholder={message.from === 'me' ? (scene.me ?? 'Me') : scene.contact.name} value={message.name} onChange={(v) => set(i, ['name'], v)} />}
              </>
            )}
          </Item>
        );
      })}
    </Group>
  );
}

export function RowsGroup({ scene }: { scene: List }) {
  const index = useStudio((s) => s.selected);
  const item = useStudio((s) => s.item);
  const change = useItems<List['rows'][number]>('rows');
  const set = (i: number, key: string, value: unknown) =>
    edit((doc) => setIn(doc, ['scenes', index, 'rows', i, key], value), { key: `row:${index}:${i}:${key}` });
  const count = scene.rows.length;
  return (
    <Group
      title="Rows"
      action={
        <button type="button" className="text-button" disabled={count >= 12} onClick={() => change((r) => [...r, { label: 'New row' }], count)}>
          Add row
        </button>
      }
    >
      {scene.rows.map((row, i) => (
        <Item
          key={i}
          index={i}
          count={count}
          open={item === i}
          label={`Row ${i + 1}`}
          onOpen={() => setState({ item: i })}
          onMove={(by) => change((r) => swap(r, i, i + by), i + by)}
          onRemove={() => change((r) => r.toSpliced(i, 1), Math.max(0, i - 1))}
        >
          <FieldRow label={`Row ${i + 1}`} at={`rows[${i}].label`} also={`rows[${i}].value`}>
            {({ id, describedBy, invalid }) => (
              <span className="pair row-pair">
                <input id={id} type="text" aria-describedby={describedBy} aria-invalid={invalid} value={row.label} onChange={(e) => set(i, 'label', e.target.value)} />
                <input type="text" aria-label={`Row ${i + 1}, value`} placeholder="None" value={row.value ?? ''} onChange={(e) => set(i, 'value', e.target.value || undefined)} />
              </span>
            )}
          </FieldRow>
        </Item>
      ))}
    </Group>
  );
}
