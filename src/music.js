export const pitches = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
export const noteName = note => pitches[note % 12] + (Math.floor(note / 12) - 1)
export const scales = {
  Major: [0, 2, 4, 5, 7, 9, 11],
  'Natural minor': [0, 2, 3, 5, 7, 8, 10],
  'Harmonic minor': [0, 2, 3, 5, 7, 8, 11],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Phrygian: [0, 1, 3, 5, 7, 8, 10],
  Lydian: [0, 2, 4, 6, 7, 9, 11],
  Mixolydian: [0, 2, 4, 5, 7, 9, 10],
  'Major pentatonic': [0, 2, 4, 7, 9],
  'Minor pentatonic': [0, 3, 5, 7, 10],
  Chromatic: Array.from({ length: 12 }, (_, i) => i),
}
const step = (value, size) => Math.round(size * Math.max(0, Math.min(1, value)))
const stufen = {
  name: 'Stufen',
  help: 'Show 1–10 fingers to play scale degrees in the selected key. Close both hands to rest.',
  degrees: f => f.fingers ? [f.fingers - 1] : [],
}
const counterpoint = {
  name: 'Counterpoint',
  help: 'Each hand plays its own line. Raise it for higher notes. Lower it to rest.',
  degrees: (f, n) => f.parts.filter(p => p.reach > .08).map(p => step((p.reach - .08) / .92, n * 2)),
}
const downbeat = {
  name: 'Downbeat',
  help: 'Strike down for a short note. Left to right sets pitch, speed sets velocity. Lift to strike again.',
  degrees: (f, n) => f.strikes.map(x => step(x, n * 2)),
}
const controls = {
  name: 'CC only',
  help: 'Send continuous controls without notes. Map the CC numbers below in your receiving instrument.',
  degrees: () => [],
}
export const syntaxes = {
  hands: {
    stufen,
    pinch: {
      name: 'Pinch',
      help: 'Touch thumb and index finger to sound a note. Move across the frame to change pitch. Release to rest.',
      degrees: (f, n) => f.parts.filter(p => p.pinch).map(p => step(p.x, n * 2)),
    },
    counterpoint, downbeat, controls,
  },
  body: {
    lift: {
      name: 'Lift',
      help: 'Raise either wrist from hip level to climb two octaves. Lower both arms to rest.',
      degrees: (f, n) => {
        const high = Math.max(0, ...f.parts.map(p => p.reach))
        return high > .08 ? [step((high - .08) / .92, n * 2)] : []
      },
    },
    expansion: {
      name: 'Expansion',
      help: 'Spread your arms to widen an interval above a held tonic. Bring your wrists together to rest.',
      degrees: (f, n) => f.spread > .04 ? [0, Math.max(1, step(f.spread, n * 2))] : [],
    },
    balance: {
      name: 'Balance',
      help: 'Lean left or right to descend or ascend from the middle tonic. Lower both wrists to rest.',
      degrees: (f, n) => f.parts.some(p => p.reach > .08) ? [step(f.tilt, n * 2)] : [],
    },
    counterpoint, downbeat, controls,
  },
}

function pitchAt(steps, root, d) {
  return root + 12 * Math.floor(d / steps.length) + steps[d % steps.length]
}

export function keyboardSpan({ root, syntax, voices, scale }) {
  const steps = scales[scale]
  const last = syntax === 'stufen' ? 9 : 2 * steps.length
  const high = pitchAt(steps, root, last + 2 * (voices - 1))
  return Math.max(2, Math.ceil(high / 12) - Math.floor(root / 12))
}

export function notesFor(frame, { mode, syntax, root, scale, voices }) {
  const steps = scales[scale]
  const n = steps.length
  const degrees = syntaxes[mode][syntax].degrees(frame, n)
  const notes = new Set()
  for (const degree of degrees) {
    for (let i = 0; i < voices; i++) {
      const d = degree + 2 * i
      const pitch = pitchAt(steps, root, d)
      if (pitch >= 0 && pitch <= 127) notes.add(pitch)
    }
  }
  return [...notes].sort((a, b) => a - b)
}

// Debounce each pitch separately so either hand can sustain while the other moves.
export class NoteGate {
  active = new Set()
  pending = new Map()

  update(notes, now, hold) {
    for (const pitch of new Set([...this.active, ...this.pending.keys(), ...notes])) {
      const wanted = notes.includes(pitch)
      if (this.active.has(pitch) === wanted) {
        this.pending.delete(pitch)
        continue
      }
      if (!this.pending.has(pitch)) this.pending.set(pitch, now)
      if (now - this.pending.get(pitch) < hold) continue
      if (wanted) this.active.add(pitch)
      else this.active.delete(pitch)
      this.pending.delete(pitch)
    }
    return [...this.active].sort((a, b) => a - b)
  }
}

// Track a short vertical excursion, then require an upstroke before re-arming.
export class Downbeat {
  hands = []
  update(parts, now) {
    if (parts.length !== this.hands.length || now - this.time > 220) this.hands = parts.map(() => ({
      armed: true, trail: [], until: 0,
    }))
    this.time = now
    let velocity = 0
    const strikes = []
    this.hands.forEach((state, index) => {
      const { x, y } = parts[index]
      const trail = state.trail
      while (trail.length && now - trail[0].time > 145) trail.shift()
      if (state.armed) {
        const first = trail[0]
        if (first && y - first.y > .046) {
          const speed = 1000 * (y - first.y) / (now - first.time)
          if (speed > .4) {
            state.armed = false
            state.x = x
            state.bottom = y
            state.until = now + 160
            velocity = Math.max(velocity, Math.min(127, Math.round(32 + speed * 65)))
          }
        }
      } else {
        state.bottom = Math.max(state.bottom, y)
        if (now >= state.until && state.bottom - y > .045) {
          state.armed = true
          trail.length = 0
        }
      }
      trail.push({ y, time: now })
      if (now < state.until) strikes.push(state.x)
    })
    return { strikes, velocity }
  }
}
