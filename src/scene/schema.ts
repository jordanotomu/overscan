import { z } from 'zod';
import { COLORS, DEFAULT_PAIRING, PAIRING_NAMES, WHITE } from '../design/palette.ts';
import { isTimeZone } from '../data/time.ts';
import { isEasing } from '../timeline/easing.ts';

const { green: GREEN = '', pink: PINK = '' } = COLORS;

const COLOR_RE = /^(#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\([\d\s.,%]+\)|transparent)$/i;

export const Color = z
  .string()
  .regex(COLOR_RE, 'expected a hex color (#rgb, #rrggbb, #rrggbbaa), rgb()/rgba(), or "transparent"');

export const Easing = z
  .string()
  .refine(isEasing, { error: 'expected an easing name (e.g. "easeOutCubic") or "cubic-bezier(x1, y1, x2, y2)"' });

const Seconds = z.number().nonnegative().max(600);
const PositiveSeconds = z.number().positive().max(600);

export const TransitionType = z.enum(['fade', 'slide-left', 'slide-up', 'zoom', 'wipe']);

export const Transition = z.strictObject({
  type: TransitionType,
  duration: z.number().positive().max(5).default(0.4),
  easing: Easing.default('easeInOutCubic'),
});

const sceneBase = {
  /** Optional id, used in error messages and by the builder. */
  id: z.string().min(1).max(64).optional(),
  /** Easing applied to the scene's own animations (entrances, pans, scrolling). */
  easing: Easing.default('easeOutCubic'),
  /** Transition from the previous scene into this one, overlapping it. Omit for a hard cut. */
  transition: Transition.optional(),
};

/** Two colors per scene: a flat field, and one color for everything printed on it. */
const pairing = {
  /** A named pairing, written "field-type". Both orders of every pair exist. */
  palette: z.enum(PAIRING_NAMES).default(DEFAULT_PAIRING),
  /** Override the pairing's field color. */
  field: Color.optional(),
  /** Override the pairing's type color. */
  color: Color.optional(),
};

/** How type arrives: already there on the cut, or sliding up from behind a short mask. */
export const Enter = z.enum(['cut', 'mask']);

const TypeSize = z.number().min(24).max(400);

// ---------------------------------------------------------------- title

export const TitleScene = z.strictObject({
  ...sceneBase,
  ...pairing,
  type: z.literal('title'),
  duration: PositiveSeconds,
  /** Set large and flush left. Line breaks are kept. */
  text: z.string().min(1).max(400),
  anchor: z.enum(['top', 'bottom']).default('bottom'),
  /** Largest size in px; the type shrinks from here if it has to. */
  size: TypeSize.optional(),
  /** A smaller line at the opposite margin. */
  note: z.string().max(200).optional(),
  enter: Enter.default('cut'),
});

// ---------------------------------------------------------------- chart

/** A time in the data: "2021-02-14T19:30-06:00", or without an offset to mean the chart's time zone. */
const DataTime = z.string().regex(/^\d{4}(-\d\d(-\d\d([T ]\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:?\d\d)?)?)?)?$/, 'expected a time like 2021-02-14T19:30');

export const ChartCameraKey = z.strictObject({
  /** Seconds into the scene. */
  at: Seconds,
  /** The data time the front of the line has reached by then. */
  time: DataTime,
  /** Hours of data across the width of the frame. */
  span: z.number().positive().max(10_000_000),
  /** Where the front of the line stands: 1 is the right edge. */
  head: z.number().min(0.2).max(1).default(0.72),
});

export const ChartCaption = z.strictObject({
  /** Appears when the line gets to this time. */
  time: DataTime,
  text: z.string().min(1).max(160),
  /** Seconds to wait after that. For several captions at the place where the line stops. */
  delay: Seconds.default(0),
  /** Seconds on screen. Omit to stay until the next caption or the end. */
  hold: PositiveSeconds.optional(),
  /** "display" is large and takes the place of the number. */
  style: z.enum(['text', 'display']).default('text'),
});

export const ChartScene = z.strictObject({
  ...sceneBase,
  ...pairing,
  type: z.literal('chart'),
  duration: PositiveSeconds,
  /** CSV or JSON file, relative to the scene file. */
  data: z.string().min(1),
  /** Column with the times. Defaults to the first. */
  x: z.string().min(1).optional(),
  /** Column with the values. Defaults to the second. */
  y: z.string().min(1).optional(),
  /** IANA name, for reading times without an offset and for every label. */
  timeZone: z.string().refine(isTimeZone, { error: 'expected a time zone name like "America/Chicago"' }).default('UTC'),
  /** What the number is. */
  title: z.string().max(80).optional(),
  /** Who published the data. Shown after the title. */
  source: z.string().max(80).optional(),
  unit: z.string().max(12).optional(),
  decimals: z.number().int().min(0).max(3).default(1),
  mark: z.enum(['area', 'line']).default('area'),
  /** Words above the plot, or inside a filled area that fills the frame. */
  layout: z.enum(['above', 'inside']).default('above'),
  /** Value at the bottom of the plot. Anything but 0 exaggerates change. */
  min: z.number().default(0),
  /** Value at the top of the plot. Defaults to just above the highest one shown. */
  max: z.number().optional(),
  /** Show the value at the front of the line. */
  readout: z.boolean().default(true),
  /** Color of words outside the filled area. Defaults to the type color. */
  ink: Color.optional(),
  /** A dotted line at one value. */
  reference: z
    .strictObject({
      value: z.number(),
      label: z.string().min(1).max(60).optional(),
      /** Appears when the line gets to this time. Omit to show it from the start. */
      from: DataTime.optional(),
    })
    .optional(),
  camera: z.array(ChartCameraKey).min(1).max(60),
  captions: z.array(ChartCaption).max(60).default([]),
});

// ---------------------------------------------------------------- list

export const ListRow = z.strictObject({
  label: z.string().min(1).max(120),
  /** Right-aligned, in figures of equal width. */
  value: z.string().max(24).optional(),
});

export const ListScene = z.strictObject({
  ...sceneBase,
  ...pairing,
  type: z.literal('list'),
  duration: PositiveSeconds,
  title: z.string().min(1).max(200).optional(),
  /** Largest title size in px. */
  size: TypeSize.optional(),
  rows: z.array(ListRow).min(1).max(12),
  /** Show every row at once, or one more every `interval` seconds. */
  reveal: z.enum(['all', 'rows']).default('all'),
  interval: z.number().positive().max(10).default(0.4),
  enter: Enter.default('cut'),
});

// ---------------------------------------------------------------- chat

export const ChatMessage = z.strictObject({
  from: z.enum(['me', 'them']),
  text: z.string().min(1).max(2000),
  /** Seconds to wait after the previous item before this one starts. */
  delay: Seconds.optional(),
  /**
   * Seconds of typing before the bubble lands. For "them" this shows a typing
   * indicator; for "me" the text is typed into the composer. 0 disables it.
   */
  typing: Seconds.optional(),
  /** Small line under the message, e.g. "Read 9:42". */
  receipt: z.string().max(60).optional(),
  /** Who said it, when that isn't the contact or you. For group conversations. */
  name: z.string().min(1).max(40).optional(),
});

export const ChatTimestamp = z.strictObject({
  timestamp: z.string().min(1).max(60),
  delay: Seconds.optional(),
});

export const ChatItem = z.union([ChatMessage, ChatTimestamp]);

export const ChatColors = z.strictObject({
  background: Color.optional(),
  header: Color.optional(),
  headerText: Color.optional(),
  outgoing: Color.optional(),
  outgoingText: Color.optional(),
  incoming: Color.optional(),
  incomingText: Color.optional(),
  meta: Color.optional(),
});

export const ChatScene = z.strictObject({
  ...sceneBase,
  ...pairing,
  type: z.literal('chat'),
  /** Seconds, or "auto" to end shortly after the last message lands. */
  duration: z.union([PositiveSeconds, z.literal('auto')]).default('auto'),
  contact: z.strictObject({
    name: z.string().min(1).max(40),
    status: z.string().max(40).optional(),
    initials: z.string().min(1).max(3).optional(),
    avatarColor: Color.optional(),
  }),
  /** Name shown on your own messages. */
  me: z.string().min(1).max(40).default('Me'),
  /** "blocks" stacks full-width speaker blocks; "phone" draws a messaging screen. */
  skin: z.enum(['blocks', 'phone']).default('blocks'),
  /** Ground of the phone skin. */
  theme: z.enum(['light', 'dark']).default('light'),
  /** Override single colors of either skin. */
  colors: ChatColors.optional(),
  /** Pause before the first message. */
  startDelay: Seconds.default(0.4),
  /** How long to hold after the last message when duration is "auto". */
  hold: Seconds.default(1.5),
  messages: z.array(ChatItem).min(1).max(200),
});

// ---------------------------------------------------------------- caption
// The first version's text card. `title` replaces it; this stays so that older
// scene files keep their layout.

export const Gradient = z.strictObject({
  from: Color,
  to: Color,
  /** Angle in degrees; 0 = left to right, 90 = top to bottom. */
  angle: z.number().min(0).max(360).default(135),
});

export const CaptionScene = z.strictObject({
  ...sceneBase,
  type: z.literal('caption'),
  duration: PositiveSeconds,
  text: z.string().min(1).max(400),
  kicker: z.string().max(60).optional(),
  subtitle: z.string().max(200).optional(),
  /** Font size in px. Omit to auto-fit the text to the safe area. */
  size: z.number().min(24).max(260).optional(),
  weight: z.union([z.literal(400), z.literal(600), z.literal(700), z.literal(800)]).default(800),
  align: z.enum(['center', 'left']).default('center'),
  color: Color.default(PINK),
  accent: Color.default(WHITE),
  /** Words (case-insensitive, punctuation ignored) to draw in the accent color. */
  highlight: z.array(z.string().min(1)).max(40).default([]),
  background: z.union([Color, Gradient]).default(GREEN),
  animation: z.enum(['fade', 'rise', 'pop', 'words']).default('rise'),
});

// ---------------------------------------------------------------- image

export const KenBurnsFrame = z.strictObject({
  /** Zoom factor relative to a cover fit. 1 = exactly fills the frame. */
  scale: z.number().min(1).max(4).default(1),
  /** Focal point in [0, 1] image coordinates. */
  x: z.number().min(0).max(1).default(0.5),
  y: z.number().min(0).max(1).default(0.5),
});

export const ImageScene = z.strictObject({
  ...sceneBase,
  ...pairing,
  type: z.literal('image'),
  duration: PositiveSeconds,
  /** PNG or JPEG path, relative to the scene file. */
  src: z.string().min(1),
  /** Fill the frame, or fill a band at one edge and leave the rest to the field color. */
  window: z
    .union([z.literal('full'), z.strictObject({ edge: z.enum(['top', 'bottom']), size: z.number().min(0.2).max(0.9) })])
    .default('full'),
  kenBurns: z
    .strictObject({ from: KenBurnsFrame, to: KenBurnsFrame })
    .default({ from: { scale: 1, x: 0.5, y: 0.5 }, to: { scale: 1, x: 0.5, y: 0.5 } }),
  /** Darkening overlay opacity, useful under captions. */
  dim: z.number().min(0).max(1).default(0),
  caption: z
    .strictObject({
      text: z.string().min(1).max(200),
      /** Within the frame, or within the field when the picture is windowed. Defaults to the edge away from the picture. */
      position: z.enum(['top', 'center', 'bottom']).optional(),
      /** Largest size in px. */
      size: TypeSize.optional(),
      /** "display" is the title face, "text" the smaller one. Windowed pictures default to display. */
      style: z.enum(['display', 'text']).optional(),
      /** Defaults to white on a full picture and to the type color on a field. */
      color: Color.optional(),
      /** Seconds after the scene starts. */
      delay: Seconds.default(0),
      enter: Enter.default('cut'),
    })
    .optional(),
});

// ---------------------------------------------------------------- document

export const Scene = z.discriminatedUnion('type', [ChartScene, TitleScene, ImageScene, ChatScene, ListScene, CaptionScene]);

export const ClipDocument = z.strictObject({
  $schema: z.string().optional(),
  version: z.literal(1).default(1),
  width: z.number().int().min(16).max(4096).multipleOf(2).default(1080),
  height: z.number().int().min(16).max(4096).multipleOf(2).default(1920),
  fps: z.number().int().min(1).max(120).default(30),
  background: Color.default('#000000'),
  scenes: z.array(Scene).min(1).max(500),
});

/** A fully defaulted, validated clip document. */
export type Clip = z.output<typeof ClipDocument>;
/** What authors write: optional fields may be omitted. */
export type ClipInput = z.input<typeof ClipDocument>;
export type SceneSpec = z.output<typeof Scene>;
export type SceneInput = z.input<typeof Scene>;
export type ChartSceneSpec = z.output<typeof ChartScene>;
export type TitleSceneSpec = z.output<typeof TitleScene>;
export type ListSceneSpec = z.output<typeof ListScene>;
export type ChatSceneSpec = z.output<typeof ChatScene>;
export type ChatItemSpec = z.output<typeof ChatItem>;
export type ChatMessageSpec = z.output<typeof ChatMessage>;
export type CaptionSceneSpec = z.output<typeof CaptionScene>;
export type ImageSceneSpec = z.output<typeof ImageScene>;
export type TransitionSpec = z.output<typeof Transition>;
export type TransitionKind = z.output<typeof TransitionType>;
export type GradientSpec = z.output<typeof Gradient>;

export const isChatMessage = (item: ChatItemSpec): item is ChatMessageSpec => 'from' in item;
