import { z } from 'zod';
import { isEasing } from '../timeline/easing.ts';

const COLOR_RE = /^(#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\([\d\s.,%]+\)|transparent)$/i;

export const Color = z
  .string()
  .regex(COLOR_RE, 'expected a hex color (#rgb, #rrggbb, #rrggbbaa), rgb()/rgba(), or "transparent"');

export const Easing = z
  .string()
  .refine(isEasing, { message: 'expected an easing name (e.g. "easeOutCubic") or "cubic-bezier(x1, y1, x2, y2)"' });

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
  /** Transition from the previous scene into this one. Overlaps the previous scene. */
  transition: Transition.optional(),
};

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
  /** Small caption under the bubble, e.g. "Read 9:42". */
  receipt: z.string().max(60).optional(),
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
  type: z.literal('chat'),
  /** Seconds, or "auto" to end shortly after the last message lands. */
  duration: z.union([PositiveSeconds, z.literal('auto')]).default('auto'),
  contact: z.strictObject({
    name: z.string().min(1).max(40),
    status: z.string().max(40).optional(),
    initials: z.string().min(1).max(3).optional(),
    avatarColor: Color.optional(),
  }),
  theme: z.enum(['light', 'dark']).default('light'),
  colors: ChatColors.optional(),
  /** Pause before the first message. */
  startDelay: Seconds.default(0.4),
  /** How long to hold after the last message when duration is "auto". */
  hold: Seconds.default(1.5),
  messages: z.array(ChatItem).min(1).max(200),
});

// ---------------------------------------------------------------- caption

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
  color: Color.default('#ffffff'),
  accent: Color.default('#facc15'),
  /** Words (case-insensitive, punctuation ignored) to draw in the accent color. */
  highlight: z.array(z.string().min(1)).max(40).default([]),
  background: z.union([Color, Gradient]).default({ from: '#0f172a', to: '#312e81', angle: 135 }),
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
  type: z.literal('image'),
  duration: PositiveSeconds,
  /** PNG or JPEG path, relative to the scene file. */
  src: z.string().min(1),
  kenBurns: z
    .strictObject({ from: KenBurnsFrame, to: KenBurnsFrame })
    .default({ from: { scale: 1, x: 0.5, y: 0.5 }, to: { scale: 1.15, x: 0.5, y: 0.5 } }),
  /** Darkening overlay opacity, useful under captions. */
  dim: z.number().min(0).max(1).default(0),
  caption: z
    .strictObject({
      text: z.string().min(1).max(200),
      position: z.enum(['top', 'center', 'bottom']).default('bottom'),
      size: z.number().min(24).max(160).default(72),
      color: Color.default('#ffffff'),
    })
    .optional(),
});

// ---------------------------------------------------------------- document

export const Scene = z.discriminatedUnion('type', [ChatScene, CaptionScene, ImageScene]);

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
export type ChatSceneSpec = z.output<typeof ChatScene>;
export type ChatItemSpec = z.output<typeof ChatItem>;
export type ChatMessageSpec = z.output<typeof ChatMessage>;
export type CaptionSceneSpec = z.output<typeof CaptionScene>;
export type ImageSceneSpec = z.output<typeof ImageScene>;
export type TransitionSpec = z.output<typeof Transition>;
export type TransitionKind = z.output<typeof TransitionType>;
export type GradientSpec = z.output<typeof Gradient>;

export const isChatMessage = (item: ChatItemSpec): item is ChatMessageSpec => 'from' in item;
