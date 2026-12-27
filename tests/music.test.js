import test from 'node:test'
import assert from 'node:assert/strict'
import { Downbeat, NoteGate, keyboardSpan, notesFor, scales } from '../src/music.js'
import { Midi } from '../src/output.js'

const base = { mode: 'hands', syntax: 'stufen', root: 60, scale: 'Major', voices: 1 }

test('Stufen counts from one, rests at zero, wraps beyond the octave and transposes chords', () => {
  const count = (fingers, settings) => notesFor({ fingers }, { ...base, ...settings })
  assert.deepEqual(count(0), [])
  assert.deepEqual(count(1), [60])
  assert.deepEqual(count(8), [72])
  assert.deepEqual(count(10), [76])
  assert.deepEqual(count(5, { root: 62, scale: 'Harmonic minor', voices: 4 }), [69, 73, 76, 79])
  assert.deepEqual(count(3, { root: 62, voices: 3 }), [66, 69, 73])
})

test('all generated MIDI pitches fit on the displayed keyboard', () => {
  for (const scale of Object.keys(scales)) {
    for (const root of [24, 60, 67, 83, 95]) {
      for (const voices of [1, 3, 4]) {
        for (const syntax of ['stufen', 'counterpoint']) {
          const settings = { ...base, root, scale, voices, syntax }
          const high = (Math.floor(root / 12) + keyboardSpan(settings)) * 12
          const notes = notesFor({ fingers: 10, parts: [{ reach: 1 }] }, settings)
          assert.ok(notes.length)
          assert.ok(notes.every(note => note >= root && note <= high && note <= 127))
        }
      }
    }
  }
})

test('two independent lines merge at unison, pinch gates, controls stay silent', () => {
  const frame = { parts: [{ x: .5, pinch: true, reach: 1 }, { x: .8, reach: 1 }] }
  assert.deepEqual(notesFor(frame, { ...base, syntax: 'counterpoint' }), [84])
  assert.deepEqual(notesFor(frame, { ...base, syntax: 'pinch' }), [72])
  assert.deepEqual(notesFor(frame, { ...base, syntax: 'controls' }), [])
})

test('arm span and balance map to intervals and scale degrees', () => {
  const body = (syntax, f) => notesFor(f, { ...base, mode: 'body', syntax })
  assert.deepEqual(body('expansion', { spread: .5 }), [60, 72])
  assert.deepEqual(body('expansion', { spread: 0 }), [])
  assert.deepEqual(body('balance', { tilt: .5, parts: [{ reach: .5 }] }), [72])
  assert.deepEqual(body('lift', { parts: [{ reach: 1 }, { reach: 0 }] }), [84])
  assert.deepEqual(body('lift', { parts: [] }), [])
})

test('jitter in one voice does not delay a stable second voice or release a held note', () => {
  const gate = new NoteGate()
  const step = (notes, time) => gate.update(notes, time, 100)
  assert.deepEqual(step([60, 67], 0), [])
  assert.deepEqual(step([60, 69], 80), [])
  assert.deepEqual(step([60, 71], 100), [60])
  assert.deepEqual(step([71], 160), [60])
  assert.deepEqual(step([60, 71], 200), [60, 71])
  assert.deepEqual(step([], 260), [60, 71])
  assert.deepEqual(step([], 360), [])
})

test('downbeats require an attack and a new upstroke, and speed determines velocity', () => {
  const beat = new Downbeat()
  const step = (time, y) => beat.update([{ x: .3, y }], time)
  assert.deepEqual(step(0, .3).strikes, [])
  assert.deepEqual(step(100, .31).strikes, [])
  const first = step(180, .39)
  assert.deepEqual(first.strikes, [.3])
  assert.deepEqual(step(350, .6).strikes, [])
  assert.deepEqual(step(420, .7).strikes, [])
  assert.deepEqual(step(500, .3).strikes, [])
  const next = step(555, .5)
  assert.ok(next.velocity > first.velocity)
  assert.deepEqual(next.strikes, [.3])
})

test('common tones sustain and notes release on the old MIDI channel before rerouting', () => {
  const midi = new Midi()
  const sent = []
  const port = { send: bytes => sent.push(bytes) }
  midi.route(port, 2)
  midi.play([60, 64], 92)
  midi.play([64, 67], 100)
  midi.route(port, 16)
  midi.play([64], 88)
  midi.stop(true)
  assert.deepEqual(sent, [
    [145, 60, 92], [145, 64, 92], [129, 60, 0], [145, 67, 100],
    [129, 64, 0], [129, 67, 0], [159, 64, 88], [143, 64, 0],
    [191, 123, 0], [191, 120, 0],
  ])
})

test('CC output is rate limited, deduplicated and optionally inverted', () => {
  const midi = new Midi()
  const sent = []
  midi.route({ send: bytes => sent.push(bytes) }, 1)
  const routes = {
    tilt: { number: 21, invert: true, enabled: true },
    height: { number: 23, enabled: false },
  }
  for (const [t, tilt] of [[0, 0], [10, 6], [36, 0], [80, 48]]) {
    midi.controls(routes, { tilt, height: 75 }, t)
  }
  assert.deepEqual(sent, [[176, 21, 127], [176, 21, 79]])
})
