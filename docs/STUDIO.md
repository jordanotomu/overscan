# The studio

![The studio: scene list, preview, inspector and timeline](studio.png)

`clipforge studio clip.json` edits one scene file in the browser. If the file doesn't exist, the first save creates it.

- The preview isn't a lookalike. The page runs the engine's own layout and frame code and shows the SVG that an export rasterizes. A test compares the two for every kind of scene.
- Drag on the timeline to scrub, trim a scene, reorder scenes, or move a message or caption in time.
- A problem shows on the field that caused it. Until it is fixed, the preview keeps the last good version and saving is off.
- **Render MP4** saves first, then renders the saved file to an MP4 beside it with the same code as `clipforge render`. Cancelling keeps the previous MP4.
- If the file changes on disk while you have unsaved edits, the studio asks before overwriting it.
- Pictures come from the scene file's folder. Put PNG or JPEG files there and they appear in the File menu of a picture scene.

| keys | |
|---|---|
| Space | play or pause |
| J, K, L | backwards, stop, forwards; press again to double the speed |
| ← → | one frame; with Shift, ten |
| ↑ ↓ | previous or next scene; with Alt, move the scene |
| [ ] | make the scene a frame shorter or longer |
| ⌘Z, ⇧⌘Z, ⌘S, ⌘D | undo, redo, save, duplicate |

Windows narrower than 900px show the preview, the transport and the scene list, without editing.

The server listens on 127.0.0.1 only, serves images only from the scene file's folder, and refuses writes from any other origin.
