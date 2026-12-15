import type { z } from 'zod';
import type {
  CaptionScene,
  ChartScene,
  ChatMessage,
  ChatScene,
  ClipInput,
  ImageScene,
  ListRow,
  ListScene,
  SceneInput,
  TitleScene,
  Transition,
  TransitionKind,
} from './schema.ts';
import { parseClip } from './validate.ts';
import type { Clip } from './schema.ts';

type TransitionArg = TransitionKind | z.input<typeof Transition>;
type WithTransition<T> = Omit<T, 'type' | 'transition'> & { transition?: TransitionArg };

export type CaptionOptions = WithTransition<Omit<z.input<typeof CaptionScene>, 'text'>>;
export type ChartOptions = WithTransition<Omit<z.input<typeof ChartScene>, 'data'>>;
export type TitleOptions = WithTransition<Omit<z.input<typeof TitleScene>, 'text'>>;
export type ListOptions = WithTransition<Omit<z.input<typeof ListScene>, 'rows'>>;
export type ImageOptions = WithTransition<Omit<z.input<typeof ImageScene>, 'src'>>;
export type ChatOptions = WithTransition<Omit<z.input<typeof ChatScene>, 'contact' | 'messages'>>;
export type MessageOptions = Omit<z.input<typeof ChatMessage>, 'from' | 'text'>;
type ChatItemInput = z.input<typeof ChatScene>['messages'][number];

const transition = (t: TransitionArg | undefined) => (typeof t === 'string' ? { type: t } : t);

/** Fluent builder for the messages of a chat scene. */
export class ChatBuilder {
  readonly items: ChatItemInput[] = [];

  /** A message from the other person (left side, typing indicator first). */
  them(text: string, opts: MessageOptions = {}): this {
    this.items.push({ from: 'them', text, ...opts });
    return this;
  }

  /** A message from the phone's owner (right side, typed into the composer first). */
  me(text: string, opts: MessageOptions = {}): this {
    this.items.push({ from: 'me', text, ...opts });
    return this;
  }

  /** A centered timestamp row, e.g. "Today 8:15 PM". */
  timestamp(text: string, delay?: number): this {
    this.items.push({ timestamp: text, ...(delay !== undefined && { delay }) });
    return this;
  }
}

/**
 * Typed, chainable way to author a clip in code. Produces exactly the same
 * document a JSON scene file would, so everything goes through one validator.
 *
 * @example
 * const doc = clip({ fps: 30 })
 *   .title('The week\nthe power\nwent out', { duration: 2 })
 *   .chart('data/load.csv', { duration: 8, source: 'ERCOT', camera: [{ at: 0, time: '2021-02-14', span: 24 }] })
 *   .build();
 */
export class ClipBuilder {
  private readonly doc: Omit<ClipInput, 'scenes'>;
  private readonly scenes: SceneInput[] = [];

  constructor(doc: Omit<ClipInput, 'scenes'> = {}) {
    this.doc = doc;
  }

  /** A line or area from a CSV or JSON file, with a camera that follows it. */
  chart(data: string, opts: ChartOptions): this {
    const { transition: t, ...rest } = opts;
    this.scenes.push({ type: 'chart', data, ...rest, ...(t && { transition: transition(t) }) });
    return this;
  }

  title(text: string, opts: TitleOptions): this {
    const { transition: t, ...rest } = opts;
    this.scenes.push({ type: 'title', text, ...rest, ...(t && { transition: transition(t) }) });
    return this;
  }

  /** Ruled rows. A row is a label, or a label and a value. */
  list(rows: (string | [label: string, value: string] | z.input<typeof ListRow>)[], opts: ListOptions): this {
    const { transition: t, ...rest } = opts;
    this.scenes.push({
      type: 'list',
      rows: rows.map((row) => (typeof row === 'string' ? { label: row } : Array.isArray(row) ? { label: row[0], value: row[1] } : row)),
      ...rest,
      ...(t && { transition: transition(t) }),
    });
    return this;
  }

  /** The older centered card; see `title` for the current one. */
  caption(text: string, opts: CaptionOptions): this {
    const { transition: t, ...rest } = opts;
    this.scenes.push({ type: 'caption', text, ...rest, ...(t && { transition: transition(t) }) });
    return this;
  }

  image(src: string, opts: ImageOptions): this {
    const { transition: t, ...rest } = opts;
    this.scenes.push({ type: 'image', src, ...rest, ...(t && { transition: transition(t) }) });
    return this;
  }

  chat(contact: z.input<typeof ChatScene>['contact'], messages: (c: ChatBuilder) => ChatBuilder, opts: ChatOptions = {}): this {
    const { transition: t, ...rest } = opts;
    const items = messages(new ChatBuilder()).items;
    this.scenes.push({ type: 'chat', contact, messages: items, ...rest, ...(t && { transition: transition(t) }) });
    return this;
  }

  /** The raw document, suitable for JSON.stringify or POST /render. */
  toJSON(): ClipInput {
    return { version: 1, ...this.doc, scenes: [...this.scenes] };
  }

  /** Validate and apply defaults. Throws SceneValidationError on bad input. */
  build(): Clip {
    return parseClip(this.toJSON(), 'ClipBuilder');
  }
}

export const clip = (doc?: Omit<ClipInput, 'scenes'>): ClipBuilder => new ClipBuilder(doc);
