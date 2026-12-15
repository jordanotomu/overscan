/**
 * The part of overscan that runs anywhere: validation, layout, timeline and
 * the frame renderer. Nothing reachable from here may import a Node module
 * (test/core.test.ts enforces it), because the studio runs this in a browser.
 *
 * Callers supply fonts with setFontSource() and images through LayoutHost.
 */
export * from './scene/schema.ts';
export { formatPath, parseClip, validateClip, SceneValidationError, type ValidationIssue, type ValidationResult } from './scene/validate.ts';
export { lintClip, MIN_CONTRAST } from './scene/lint.ts';
export { layoutClip, AssetError, type CompiledClip, type CompiledScene, type ImageAsset, type LayoutHost } from './layout.ts';
export { renderFrameSvg, type FrameOptions } from './render/frame.ts';
export { buildTimeline, frameTime, stateAt, TimelineError, type Timeline, type TimelineEntry } from './timeline/timeline.ts';
export { EASING_NAMES, getEasing, type EasingName } from './timeline/easing.ts';
export { FONT_FILES, setFontSource, type Face, type FontSource, type FontWeight } from './text/fonts.ts';
export { COLORS, contrast, DEFAULT_PAIRING, PAIRING_NAMES, PAIRINGS, parseHex, resolvePairing, type Pairing } from './design/palette.ts';
export { frameGrid } from './design/frame.ts';
export { arrivalAt, viewAt, type Camera, type View } from './scenes/chart/camera.ts';
export type { ChartLayout } from './scenes/chart/layout.ts';
export { columnsOf, parseSeries, DataError, type Series } from './data/series.ts';
export { formatTime, HOUR, isTimeZone, momentLabel, parseTime } from './data/time.ts';
