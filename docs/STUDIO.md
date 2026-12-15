# The studio

![The studio: scene list, preview, inspector and timeline](studio.png)

`overscan studio clip.json` edits one scene file in the browser. If the file doesn't exist, the first save creates it.

## Make a chart

1. Put a CSV in the same folder as the scene file, or in a folder under it.
2. In the scene list, choose **Add**, then **Chart**. It starts with a camera that follows the line and pulls back at the end.
3. Pick the file and its columns at the top of the inspector.
4. Drag a bar on the **Camera** track to change when the line gets somewhere. Click it to change where, and how many hours are in view.
5. Move the playhead and press **Add caption at playhead**. Drag it on the **Text** track. A caption belongs to a moment in the data, so it moves along when you change the camera.

Delete removes the caption or camera move you have selected.

## Good to know

- The preview isn't a lookalike. The page runs the engine's own layout and frame code and shows the SVG that an export rasterizes. A test compares the two for every kind of scene.
- Drag on the timeline to scrub, trim a scene, reorder scenes, or move a camera move, caption or message in time.
- A problem shows on the field that caused it. Until it is fixed, the preview keeps the last good version and saving is off.
- **Render MP4** saves first, then renders the saved file to an MP4 beside it with the same code as `overscan render`. Cancelling keeps the previous MP4.
- If the file changes on disk while you have unsaved edits, the studio asks before overwriting it.
- Data and pictures come from the scene file's folder. CSV, JSON, PNG and JPEG files there appear in the File menu of a chart or picture. Switch back to the window to pick up changes.

| keys | |
|---|---|
| Space | play or pause |
| J, K, L | backwards, stop, forwards; press again to double the speed |
| ← → | one frame; with Shift, ten |
| ↑ ↓ | previous or next scene; with Alt, move the scene |
| [ ] | make the scene a frame shorter or longer |
| ⌘Z, ⇧⌘Z, ⌘S, ⌘D | undo, redo, save, duplicate |

Windows narrower than 900px show the preview, the transport and the scene list, without editing.

The server listens on 127.0.0.1 only, serves data and images only from the scene file's folder, and refuses writes from any other origin.
