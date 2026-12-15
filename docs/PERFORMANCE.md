# Speed

Apple M4 Pro (12 cores), Node 26.13. The machine was busy with other work, so treat these as a floor.

`npm run bench -- --workers 1,2,4,8 --runs 2`: the 780-frame blackout video, cache off.

| workers | render only (fps) | render + encode (fps) |
|--------:|------------------:|----------------------:|
| 1 | 304.6 | 263.8 |
| 2 | 557.0 | 309.5 |
| 4 | 951.4 | 279.3 |
| 8 | 1154.1 | 270.7 |

- The video encoder is the limit from 2 workers on, at about nine times real time.
- Photos are decoded once and resampled from shared memory. `npm run bench -- test/fixtures/scenes.json --workers 1 --runs 1` gives 37.3 ms a photo frame that way and 80.5 ms through resvg.

`npm run bench:scrub`: the playhead dragged back and forth for 6 seconds in headless Chrome on a 60 Hz screen. With the machine overloaded, the preview painted 43.4 times a second, with a median of 16.7 ms between paints and a longest gap of 133.3 ms.
