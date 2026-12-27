import { handsFrame, bodyFrame, clamp } from './gestures.js'

const { sin, cos } = Math
const pattern = [10, 8, 5, 7, 9, 6, 3, 5, 8, 10, 7, 4]
const fingers = [
  [[-.075, -.065], [-.145, -.128], [-.203, -.182], [-.276, -.231]],
  [[-.103, -.260], [-.14, -.383], [-.159, -.456], [-.174, -.526]],
  [[-.028, -.283], [-.035, -.427], [-.038, -.510], [-.04, -.582]],
  [[.047, -.271], [.074, -.404], [.091, -.472], [.105, -.536]],
  [[.116, -.234], [.164, -.327], [.193, -.385], [.222, -.438]],
]

function handModel(t, side, count, previous, fade, aspect, pinch, y) {
  const x = .5 + side * (.218 + .045 * sin(t * 1.52) + side * .025 * cos(t * 1.1))
  const wrist = { x, y: y ?? .788 + .052 * sin(t * 1.7 + side * 1.4) }
  const a = side * (-.13 + .22 * sin(t * 1.28 + side)) + .07 * sin(2 * t)
  const scale = Math.min(1.05, .51 * aspect)
  function project([u, v]) {
    u *= side
    return { x: x + scale * (u * cos(a) - v * sin(a)) / aspect, y: wrist.y + scale * (u * sin(a) + v * cos(a)) }
  }
  const points = [wrist]
  const order = [5, 1, 2, 3, 4]
  fingers.forEach((finger, i) => {
    const open = Number(count >= order[i]) * fade + Number(previous >= order[i]) * (1 - fade)
    const bend = 1 - open
    finger.forEach(([u, v], j) => {
      const [x0, y0] = finger[0]
      if (pinch && i <= 1) {
        const w = (j / 3) ** 2
        u += (-.19 - u) * w
        v += (-.335 - v) * w
      } else if (i === 0) {
        u += bend * (.025 + .061 * j)
        v += bend * .011 * j
      } else if (j) {
        u += bend * (x0 * .8 - u)
        v += bend * (y0 + [0, -.048, .043, .115][j] - v)
      }
      points.push(project([u, v]))
    })
  })
  return { points }
}

function pose(t, aspect, manual) {
  const points = Array.from({ length: 33 }, () => ({ x: .5, y: .5, visibility: 0 }))
  const s = Math.min(1, aspect * 1.24)
  const put = (i, x, y) => { points[i] = { x: .5 + s * x / aspect, y: .5 + s * (y - .5), visibility: 1 } }
  const lean = manual ? (manual.x - .5) * 1.4 : .44 * sin(t * 1.37)
  const x = sin(lean) * .234
  const y = .532 - cos(lean) * .234
  put(0, x + .113 * sin(lean), y - .113 * cos(lean))
  for (const dir of [-1, 1]) {
    const i = dir === 1 ? 0 : 1
    const sx = x + dir * .106 * cos(lean)
    const sy = y + dir * .106 * sin(lean)
    const ra = manual ? (manual.y - .54) * 3.2 : 1.08 * sin(1.61 * t + dir * .8)
    const elbow = ra + .42 + .17 * sin(t * 3 + dir)
    const ex = sx + dir * .16 * cos(elbow)
    const ey = sy + .16 * sin(elbow)
    put(11 + i, sx, sy)
    put(13 + i, ex, ey)
    put(15 + i, ex + dir * .155 * cos(ra - .55), ey + .155 * sin(ra - .55))
    put(23 + i, dir * .072, .532)
    put(25 + i, dir * .117 + .018 * sin(t * 2), .727)
    put(27 + i, dir * .143, .916)
    put(31 + i, dir * .207, .941)
  }
  return bodyFrame(points, aspect)
}

// Feed the preview through the same feature extraction as the camera.
export function simulate(t, mode, syntax, aspect, manual) {
  if (mode === 'body') return pose(t, aspect, manual)
  const beat = t / 1.62
  const index = ((Math.floor(beat) % pattern.length) + pattern.length) % pattern.length
  const count = manual ? Math.round(manual.x * 10) : pattern[index]
  const prev = manual ? count : pattern.at(index - 1)
  const fade = clamp(beat % 1 * 7)
  const hands = [-1, 1].map(side => {
    const share = total => side === -1 ? Math.ceil(total / 2) : Math.floor(total / 2)
    const pinch = syntax === 'pinch'
    const touching = pinch && (manual ? side === 1 : sin(3 * t + side) > -.26)
    const lift = syntax === 'counterpoint' || syntax === 'downbeat'
    const y = manual ? .49 + .49 * manual.y : lift ? .74 + .15 * sin((syntax === 'downbeat' ? 4.2 : 2) * t + side) : undefined
    const hand = handModel(t, side, pinch || lift ? 5 : share(count),
      pinch || lift ? 5 : share(prev), fade, aspect, touching, y)
    if (manual && touching) {
      const dx = manual.x - hand.points[9].x
      for (const point of hand.points) point.x += dx
    }
    return hand
  })
  return handsFrame(hands, aspect)
}
