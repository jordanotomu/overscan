/**
 * The part of clipforge that runs anywhere: validation, layout, timeline and
 * the frame renderer. Nothing reachable from here may import a Node module
 * (test/core.test.ts enforces it), because the studio runs this in a browser.
 *
 * Callers supply fonts with setFontSource() and images through LayoutHost.
 */
export * from './scene/schema.ts';
export { formatPath, parseClip, validateClip, SceneValidationError, type ValidationIssue, type ValidationResult } from './scene/validate.ts';
export { layoutClip, AssetError, type CompiledClip, type CompiledScene, type ImageAsset, type LayoutHost } from './layout.ts';
export { renderFrameSvg } from './render/frame.ts';
export { buildTimeline, frameTime, stateAt, TimelineError, type Timeline, type TimelineEntry } from './timeline/timeline.ts';
export { EASING_NAMES, getEasing, type EasingName } from './timeline/easing.ts';
export { FONT_WEIGHTS, setFontSource, type FontSource, type FontWeight } from './text/fonts.ts';
