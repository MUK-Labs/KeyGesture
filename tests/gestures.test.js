import test from 'node:test'
import assert from 'node:assert/strict'
import { bodyFrame, extended, handsFrame, MacroFilter } from '../src/gestures.js'
import { simulate } from '../src/demo.js'

test('finger counts survive reflection, rotation and scaling', () => {
  for (let count = 0; count <= 10; count++) {
    const frame = simulate(.5, 'hands', 'stufen', 1.8, { x: count / 10, y: .5 })
    assert.equal(frame.fingers, count)
    for (const hand of frame.parts) {
      const rotated = hand.points.map(p => ({ x: 3 * p.y, y: 5.4 * p.x }))
      assert.deepEqual(extended(rotated), hand.up)
    }
  }
  assert.equal(handsFrame([], 1), null)
})

test('body requires a visible torso, tracks tilt and normalizes wrist span to torso length', () => {
  const points = []
  for (const [i, x, y] of [[11, .4, .3], [12, .6, .3], [23, .42, .55], [24, .58, .55],
    [15, .05, .3], [16, .95, .3]]) points[i] = { x, y }
  const arms = bodyFrame(points, 1)
  assert.equal(arms.spread, 1)
  assert.equal(arms.tilt, .5)
  assert.equal(arms.height, .5)
  points[15].x = .47
  points[16].x = .53
  points[11].x += .08
  points[12].x += .08
  const tight = bodyFrame(points, 1)
  assert.equal(tight.spread, 0)
  assert.ok(tight.tilt > .5)
  points[11].visibility = .2
  assert.equal(bodyFrame(points, 1), null)
})

test('movement is based on elapsed time and ignores changes in landmark count', () => {
  const filter = new MacroFilter()
  const move = (x, t, n = 1) => filter.update({
    tracks: Array(n).fill({ x, y: 0 }), tilt: .5, spread: 1, height: 1,
  }, t, 1, 0).movement
  assert.equal(move(0, 0), 0)
  const fast = move(.08, 100)
  assert.ok(fast > .5)
  assert.ok(Math.abs(fast - move(.12, 150)) < 1e-6)
  assert.equal(move(.12, 200), 0)
  assert.equal(move(.8, 250, 2), 0)
  assert.equal(move(.1, 300, 2), 1)
  filter.reset()
  assert.equal(move(.2, 350), 0)
})

test('smoothing reduces abrupt CC changes and reaches the target when held', () => {
  const filter = new MacroFilter()
  const update = (height, now) => filter.update({ tracks: [], height, tilt: .5, spread: 0 }, now, 1, 100)
  update(0, 0)
  const start = update(1, 20).height
  assert.ok(start > 0 && start < .25)
  for (let i = 1; i < 10; i++) update(1, i * 100)
  assert.ok(update(1, 1000).height > .999)
})
