# KeyGesture

Play MIDI notes, chords and continuous controls with your hands or body. Choose a musical syntax to change the relationship between gesture and sound. Use the built-in synth to listen or route MIDI to another instrument.

## Play locally

Use Node.js 20 or later and Python 3. From this folder, run the following once to install the dependencies and download the two models.

```sh
npm ci
npm run models
```

Run `npm start` and open [KeyGesture](http://127.0.0.1:8765/) in Chrome. After setup the app works offline. The demo and synth need only the static page and its source files. Camera tracking loads the installed MediaPipe runtime and models on demand.

1. Switch on **Synth** to hear the demo. In **Hands → Stufen**, drag across the preview to change the number of fingers. Try **D**, **Harmonic minor**, **Triad** and play 1 → 4 → 5 → 1.
2. Select **Start camera** and allow access. Show your palms and keep each fingering steady for the selected **Note hold** time. Closing both hands rests. Use the eye button to hide the video while keeping the landmarks.
3. Switch to **Body**. Face the camera and step back until your shoulders, wrists and hips are visible. Try **Expansion** and slowly open your arms. You can also try the body demo by dragging up to raise your arms and sideways to lean.
4. **Panic** or **Esc** releases the notes, sends All Notes Off and All Sound Off on the selected channel, and suspends output until **Resume**. Hiding the tab stops camera capture. Tracking loss releases sounding notes after 220 ms. CC transmission stops and the receiver retains its last values.

Frames are processed locally. The app does not record camera images or request the microphone. Settings persist in this browser. Camera access, MIDI destination, demo MIDI and synth playback start off on each load.

## Musical syntaxes

| Syntax | Tracking | How to play |
| --- | --- | --- |
| Stufen | Hands | Add up the extended fingers across both hands. One is the tonic, two the next scale degree and so on through ten. Zero rests. |
| Pinch | Hands | Bring thumb and index finger together to sound a note. Move horizontally for pitch and release to rest. |
| Lift | Body | The higher wrist sets the pitch over two octaves. Lower both arms to rest. |
| Expansion | Body | Open a variable interval above a held tonic with wrist separation. Bring the hands together to release. |
| Balance | Body | Raise a wrist and lean left or right to descend or ascend from the middle tonic. Lower both arms to rest. |
| Counterpoint | Either | Each hand controls a voice by height. Lower the hand to release its voice. Unisons merge. |
| Downbeat | Either | Strike down to trigger a 160 ms note. Horizontal position selects pitch, speed sets velocity. Lift before the next stroke. |
| CC only | Either | Disable all notes while continuing to send enabled controls. |

Voicings stack alternate degrees of the selected scale. The seventh chord on degree V of D harmonic minor plays A, C♯, E and G. Pitches above MIDI 127 are omitted. The keyboard highlights every note and the readout names the lowest one. **Note hold** filters short changes separately for each pitch. Downbeat bypasses this filter.

## Route MIDI

Choose **MIDI output → Connect MIDI**, grant permission, then choose a destination and channel. On macOS, enable a bus in [Audio MIDI Setup's IAC Driver](https://support.apple.com/guide/audio-midi-setup/transfer-midi-information-between-apps-ams1013/mac). Select that bus as the destination here and as the input in the DAW. Keep the KeyGesture tab visible. To send from the simulation, explicitly enable **Send demo gestures to MIDI**. The Synth switch controls only local monitoring.

Each enabled macro sends changing values from 0 to 127, up to 30 times per second. Adjust **Smoothing** to trade response speed for steadiness. Edit the CC field to assign a unique number from 0 to 119. The diagonal arrow inverts the range. For MIDI learn, temporarily turn off the other macros.

| Macro | Default | Hands | Body |
| --- | --- | --- | --- |
| Movement | CC 20 | Average speed of tracked hand landmarks | Average speed of visible head, limb and torso landmarks |
| Tilt | CC 21 | Mean sideways palm angle | Torso lean from hips to shoulders, centred near 64 |
| Spread | CC 22 | Distance between palms, or thumb-to-little-finger opening for one hand | Horizontal wrist separation relative to torso length |
| Height | CC 23 | Mean palm height in the frame | Mean wrist elevation above the hips |

The camera view is mirrored. Tilt measures side-to-side inclination in that image, without estimating forward bend. For an effects-only patch try Body → CC only, then map movement to delay feedback, tilt to pan and spread to a filter cutoff.

## Development

- `npm test` runs the musical, landmark and MIDI tests.
- With `npm start` running, run `npx playwright install chromium` once and then `npm run test:browser`. The browser tests simulate MIDI and camera access and run both real trackers. Set `CHROMIUM` to an existing Chromium executable to use that instead.
- For positive detection tests set `KEYGESTURE_FIXTURES` to a directory containing MediaPipe's [pointing hand](https://storage.googleapis.com/mediapipe-assets/pointing_up.jpg), [fist](https://storage.googleapis.com/mediapipe-assets/fist.jpg), [two hands](https://storage.googleapis.com/mediapipe-assets/right_hands.jpg) and [pose](https://storage.googleapis.com/mediapipe-assets/pose.jpg) JPEGs under their original filenames.
- `src/gestures.js` extracts measurements. Add musical interpretations to `syntaxes` in `src/music.js` using zero-based scale degrees. `src/output.js` sends the resulting MIDI and synthesizes local audio.

Tracking uses Google's [Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js) and [Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js). [Web MIDI](https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API) requires a compatible browser and a secure context. DM Sans is bundled under the [SIL Open Font License](assets/dm-sans-LICENSE.txt).

[📝 ToDo](https://trello.com/c/wL2jKvoC/88-keygesture)
