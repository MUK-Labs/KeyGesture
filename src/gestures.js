// Display coordinates are mirrored, normalized to the camera frame, y down.
export const clamp = value => Math.max(0, Math.min(1, value))
const mean = values => values.reduce((a, b) => a + b, 0) / values.length
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0))
const visible = p => p && (p.visibility ?? 1) >= .5 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1

export const macros = {
  movement: ['Movement', 'Average landmark speed'],
  tilt: ['Tilt', 'Lean left or right, centred at 64'],
  spread: ['Spread', 'Distance between hands, or the span of one hand'],
  height: ['Height', 'Average hand height'],
}

export function pixels(points, aspect) {
  return points.map(({ x, y }) => ({ x: x * aspect, y }))
}

// The ratio of direct reach to path length is independent of hand orientation.
export function extended(points) {
  const width = distance(points[5], points[17])
  return [4, 8, 12, 16, 20].map(tip => {
    const [base, joint, last, end] = points.slice(tip - 3, tip + 1)
    const length = distance(base, joint) + distance(joint, last) + distance(last, end)
    if (distance(base, end) < .91 * length) return false
    if (tip === 4) {
      return distance(end, points[5]) > .72 * width && distance(end, points[17]) > 1.15 * width
    }
    return distance(points[0], end) > distance(points[0], joint) + .27 * length
  })
}

function tilt(from, to, aspect) {
  const angle = Math.atan2((to.x - from.x) * aspect, from.y - to.y)
  return clamp(.5 + angle / (Math.PI / 2))
}

export function handsFrame(hands, aspect) {
  if (!hands.length) return null
  const parts = hands.map(({ points, world }) => {
    const flat = pixels(points, aspect)
    const geometry = world ?? flat
    const up = extended(geometry)
    const span = distance(flat[5], flat[17]) || .001
    const palm = points[9]
    return {
      points, up, x: palm.x, y: palm.y,
      tilt: tilt(points[0], palm, aspect),
      aperture: clamp((distance(flat[4], flat[20]) / span - .7) / 1.9),
      pinch: distance(flat[4], flat[8]) / span < .36,
      reach: clamp((.86 - palm.y) / .72),
    }
  }).sort((a, b) => a.x - b.x)
  return {
    parts,
    fingers: parts.reduce((sum, hand) => sum + hand.up.filter(Boolean).length, 0),
    tracks: parts.flatMap(part => part.points),
    tilt: mean(parts.map(hand => hand.tilt)),
    height: mean(parts.map(hand => hand.reach)),
    spread: parts.length === 2 ? clamp((parts[1].x - parts[0].x - .08) / .66) : parts[0].aperture,
  }
}

const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

export function bodyFrame(points, aspect) {
  if (!points || ![11, 12, 23, 24].every(i => visible(points[i]))) return null
  const shoulders = midpoint(points[11], points[12])
  const hips = midpoint(points[23], points[24])
  const torso = Math.hypot((hips.x - shoulders.x) * aspect, hips.y - shoulders.y)
  if (torso < .07) return null
  const parts = [15, 16].filter(i => visible(points[i])).map(i => ({
    x: points[i].x, y: points[i].y, reach: clamp((hips.y - points[i].y) / (2 * torso)),
  }))
  return {
    points, parts,
    tracks: [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
      .map(i => visible(points[i]) ? points[i] : null),
    tilt: tilt(hips, shoulders, aspect),
    height: parts.length ? mean(parts.map(part => part.reach)) : 0,
    spread: parts.length === 2 ? clamp((Math.abs(parts[1].x - parts[0].x) * aspect / torso - .65) / 2.65) : 0,
  }
}

// Filter in seconds so the same settings work at different camera frame rates.
export class MacroFilter {
  reset() {
    this.previous = this.values = null
  }

  update(frame, time, aspect, smoothing) {
    const dt = (time - this.time) / 1000
    const last = this.previous
    const speeds = []
    if (last?.length === frame.tracks.length && dt > 0 && dt < .3) {
      frame.tracks.forEach((p, i) => {
        const q = last[i]
        if (p && q) speeds.push(Math.hypot((p.x - q.x) * aspect, p.y - q.y) / dt)
      })
    }
    this.previous = frame.tracks
    this.time = time
    const movement = speeds.length ? clamp((mean(speeds) - .035) / 1.1) : 0
    const values = { movement, tilt: frame.tilt, spread: frame.spread, height: frame.height }
    if (this.values && smoothing > 0 && dt < .3) {
      const alpha = 1 - Math.exp(-1000 * dt / smoothing)
      for (const key of Object.keys(values)) {
        const prev = this.values[key]
        values[key] = prev + (values[key] - prev) * alpha
      }
    }
    this.values = values
    return values
  }
}
