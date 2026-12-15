import { createContext, useContext, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { PAIRING_NAMES, PAIRINGS, parseHex, type ValidationIssue } from '../../../src/core.ts';

export interface FieldIssues {
  issues: readonly ValidationIssue[];
  warnings: readonly ValidationIssue[];
  /** Put before every field's own path, e.g. "scenes[3]". */
  base: string;
}

export const IssueContext = createContext<FieldIssues>({ issues: [], warnings: [], base: '' });

const join = (base: string, at: string) => (base && at && !at.startsWith('[') ? `${base}.${at}` : base + at);

interface Problem {
  text: string;
  blocking: boolean;
}

/** The validator's complaint about one field, if it has any. */
function useProblem(at: string, also: string | undefined, per: number): { path: string; second: string | undefined; problem: Problem | undefined } {
  const { issues, warnings, base } = useContext(IssueContext);
  const path = join(base, at);
  const second = also === undefined ? undefined : join(base, also);
  const here = (i: ValidationIssue) => i.path === path || i.path === second;
  const issue = issues.find(here);
  const text = issue?.message ?? warnings.find(here)?.message;
  return { path, second, problem: text === undefined ? undefined : { text: plain(text, per), blocking: issue !== undefined } };
}

/**
 * Zod's wording, said the way the rest of the studio talks. `per` converts
 * limits to the unit the field shows: 100 for percent, the frame rate for frames.
 */
export function plain(message: string, per = 1): string {
  const limit = (n: string | undefined) => String(Math.round(Number(n) * per * 100) / 100);
  const small = /^Too small: expected (\w+) to (?:be|have) (>=?)(-?[\d.]+)/.exec(message);
  if (small) return small[1] === 'string' ? 'Can’t be empty' : small[1] === 'array' ? 'Needs at least one' : `Has to be ${small[2] === '>' ? 'more than' : 'at least'} ${limit(small[3])}`;
  const big = /^Too big: expected (\w+) to (?:be|have) <=?(-?[\d.]+)/.exec(message);
  if (big) return big[1] === 'string' ? `At most ${big[2] ?? ''} characters` : `Can’t be more than ${limit(big[2])}`;
  return message.charAt(0).toUpperCase() + message.slice(1);
}

interface FieldProps {
  label: string;
  /** Path inside the current scene. Ties validation messages to this field. */
  at: string;
}

interface RowProps extends FieldProps {
  children: (ids: { id: string; describedBy: string | undefined; invalid: boolean }) => ReactNode;
  local?: string | undefined;
  tall?: boolean;
  /** A second path whose problems show here too, when one row edits two values. */
  also?: string;
  per?: number | undefined;
}

/** Label on the left, control on the right, and any problem with the value right below it. */
export function FieldRow({ label, at, children, local, tall, also, per = 1 }: RowProps) {
  const id = useId();
  const { path, second, problem } = useProblem(at, also, per);
  const shown = local ? { text: local, blocking: true } : problem;
  return (
    <div className={`field${tall ? ' tall' : ''}`} data-path={path} data-also={second}>
      <label htmlFor={id}>{label}</label>
      <div className="field-control">{children({ id, describedBy: shown ? `${id}-problem` : undefined, invalid: shown?.blocking ?? false })}</div>
      {shown && (
        <p className="problem" id={`${id}-problem`}>
          {shown.text}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, at, value, onChange, multiline, placeholder }: FieldProps & { value: string | undefined; onChange: (v: string | undefined) => void; multiline?: boolean; placeholder?: string }) {
  return (
    <FieldRow label={label} at={at} tall={multiline ?? false}>
      {({ id, describedBy, invalid }) => {
        const shared = { id, value: value ?? '', placeholder, 'aria-describedby': describedBy, 'aria-invalid': invalid };
        return multiline ? (
          <textarea {...shared} rows={Math.max(1, (value ?? '').split('\n').length)} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <input {...shared} type="text" onChange={(e) => onChange(e.target.value || undefined)} />
        );
      }}
    </FieldRow>
  );
}

export interface NumberInputProps {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  step?: number;
  /** Decimals shown. */
  digits?: number;
  placeholder?: string | undefined;
  unit?: string;
  /** Shown units per stored unit, for limits in messages. */
  per?: number;
  /** Empty means "use the default". */
  optional?: boolean;
  onInvalid?: (message: string | undefined) => void;
  id?: string;
  label?: string;
  describedBy?: string | undefined;
  invalid?: boolean;
}

const show = (v: number | undefined, digits: number) => (v === undefined ? '' : digits > 0 ? v.toFixed(digits) : String(v));

/** Type a number, or use the up and down arrows; Shift makes steps ten times bigger. */
export function NumberInput({ value, onChange, step = 1, digits = 0, placeholder, unit, optional, onInvalid, id, label, describedBy, invalid }: NumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const take = (text: string) => {
    setDraft(text);
    const trimmed = text.trim().replace(',', '.');
    if (trimmed === '') {
      onInvalid?.(optional ? undefined : 'Enter a number');
      if (optional) onChange(undefined);
      return;
    }
    const parsed = Number(trimmed);
    onInvalid?.(Number.isFinite(parsed) ? undefined : 'Enter a number');
    if (Number.isFinite(parsed)) onChange(parsed);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const by = step * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
    const from = value ?? (Number(placeholder) || 0);
    setDraft(null);
    onInvalid?.(undefined);
    onChange(Math.round((from + by) * 1e4) / 1e4);
  };
  return (
    <span className="number">
      <input
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={draft ?? show(value, digits)}
        onChange={(e) => take(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setDraft(null);
          onInvalid?.(undefined);
        }}
      />
      {unit && <span aria-hidden="true">{unit}</span>}
    </span>
  );
}

export function NumberField({ label, at, per, ...input }: FieldProps & Omit<NumberInputProps, 'id' | 'label' | 'onInvalid'>) {
  const [local, setLocal] = useState<string>();
  return (
    <FieldRow label={label} at={at} local={local} per={per}>
      {({ id, describedBy, invalid }) => <NumberInput {...input} id={id} describedBy={describedBy} invalid={invalid} onInvalid={setLocal} />}
    </FieldRow>
  );
}

/** Two numbers that belong together, such as a start and an end. */
export function PairField({ label, at, names, values, onChange, step = 0.01, digits = 2 }: FieldProps & { names: [string, string]; values: [number, number]; onChange: (index: 0 | 1, v: number) => void; step?: number; digits?: number }) {
  const [local, setLocal] = useState<string>();
  return (
    <FieldRow label={label} at={at} local={local}>
      {({ id, describedBy, invalid }) => (
        <span className="pair">
          {([0, 1] as const).map((i) => (
            <NumberInput
              key={i}
              {...(i === 0 && { id })}
              label={`${label}, ${names[i]}`}
              value={values[i]}
              step={step}
              digits={digits}
              describedBy={describedBy}
              invalid={invalid}
              onInvalid={setLocal}
              onChange={(v) => v !== undefined && onChange(i, v)}
            />
          ))}
        </span>
      )}
    </FieldRow>
  );
}

export function SelectField<V extends string>({ label, at, value, options, onChange }: FieldProps & { value: V; options: readonly (readonly [V, string])[]; onChange: (v: V) => void }) {
  return (
    <FieldRow label={label} at={at}>
      {({ id, describedBy, invalid }) => (
        <select id={id} value={value} aria-describedby={describedBy} aria-invalid={invalid} onChange={(e) => onChange(e.target.value as V)}>
          {options.map(([v, name]) => (
            <option key={v} value={v}>
              {name}
            </option>
          ))}
        </select>
      )}
    </FieldRow>
  );
}

const bare = (color: string) => color.replace(/^#/, '').toUpperCase();

/** A swatch that opens the system color picker, and the hex value next to it. */
export function ColorField({ label, at, value, onChange }: FieldProps & { value: string; onChange: (v: string | undefined) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const take = (text: string) => {
    setDraft(text);
    const hex = text.trim().replace(/^#?/, '#');
    if (parseHex(hex)) onChange(hex.toUpperCase());
  };
  const bad = draft !== null && !parseHex(draft.trim().replace(/^#?/, '#'));
  return (
    <FieldRow label={label} at={at} local={bad ? 'Six hex digits, like 0E4F38' : undefined}>
      {({ id, describedBy, invalid }) => (
        <span className="color">
          <input type="color" aria-label={`${label}, color picker`} value={parseHex(value) ? value.toLowerCase() : '#000000'} onChange={(e) => onChange(e.target.value.toUpperCase())} />
          <input
            id={id}
            type="text"
            className="mono"
            spellCheck={false}
            autoComplete="off"
            aria-describedby={describedBy}
            aria-invalid={invalid}
            value={draft ?? bare(value)}
            onChange={(e) => take(e.target.value)}
            onBlur={() => setDraft(null)}
          />
        </span>
      )}
    </FieldRow>
  );
}

const pairName = (name: string) => {
  const [field = '', type = ''] = name.split('-');
  return `${field.charAt(0).toUpperCase()}${field.slice(1)} field, ${type} type`;
};

/** Every tested pairing: the larger part is the field, the smaller the type. */
export function PairingField({ label, at, value, onChange }: FieldProps & { value: string | undefined; onChange: (name: string) => void }) {
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (by === undefined) return;
    e.preventDefault();
    const i = value === undefined ? 0 : PAIRING_NAMES.indexOf(value) + by;
    const next = PAIRING_NAMES[(i + PAIRING_NAMES.length) % PAIRING_NAMES.length];
    if (next === undefined) return;
    onChange(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-name="${next}"]`)?.focus();
  };
  return (
    <FieldRow label={label} at={at} tall>
      {({ id }) => (
        <div className="pairings" role="radiogroup" aria-label={label} id={id} onKeyDown={move}>
          {PAIRING_NAMES.map((name, i) => {
            const pair = PAIRINGS[name];
            const on = name === value;
            return (
              <button
                key={name}
                type="button"
                role="radio"
                data-name={name}
                aria-checked={on}
                aria-label={pairName(name)}
                title={pairName(name)}
                tabIndex={on || (value === undefined && i === 0) ? 0 : -1}
                style={{ background: pair?.field, color: pair?.color }}
                onClick={() => onChange(name)}
              />
            );
          })}
        </div>
      )}
    </FieldRow>
  );
}

export function Group({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="group" aria-label={title}>
      <header>
        <h3>{title}</h3>
        {action}
      </header>
      {children}
    </section>
  );
}
