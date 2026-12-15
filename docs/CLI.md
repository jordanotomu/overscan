# Command line

```text
clipforge render <scene.json> -o <out.mp4> [--fps 30] [--workers N] [--preview out.gif]
                 [--cache-dir DIR | --no-cache] [--cache-max-mb 2048] [--crf 18] [--preset medium]
clipforge studio <scene.json> [--port 4400]
clipforge validate <scene.json>                        # errors, then warnings
clipforge still <scene.json> --at <seconds> -o f.png
clipforge serve [--port 8787] [--concurrency 1] [--workers N] [--assets DIR]
```

Errors name the exact field. Warnings cover things that are valid but probably wrong: characters the fonts can't draw (emoji, mostly), contrast below 4.5:1, text that doesn't fit, and messages that land after their scene ends.

```text
$ clipforge validate broken.json
error: Invalid scene in broken.json:
  - scenes[0].contact.name: Too small: expected string to have >=1 characters
  - scenes[0].messages[0].from: Invalid option: expected one of "me"|"them"
```
