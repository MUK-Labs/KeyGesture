import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors = []
page.on('pageerror', error => errors.push(error.message))
page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()) })
page.setDefaultTimeout(7500)
const fixturePath = process.env.KEYGESTURE_FIXTURES
async function showFrame(name) {
  const file = await readFile(path.join(fixturePath, name + '.jpg'))
  await page.evaluate(async data => {
    const img = new Image()
    img.src = 'data:image/jpeg;base64,' + data
    await img.decode()
    const { width, height } = window.streamCanvas
    const scale = Math.min(width / img.width, height / img.height)
    const w = scale * img.width
    const h = scale * img.height
    const ctx = window.streamCanvas.getContext('2d')
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h)
  }, file.toString('base64'))
}

try {
  await page.addInitScript(() => {
    window.sent = []
    const port = { id: 'loop', name: 'Test bus', state: 'connected', send: bytes => window.sent.push(bytes) }
    window.midiAccess = { outputs: new Map([[port.id, port]]) }
    navigator.requestMIDIAccess = async () => window.midiAccess
    window.streamCanvas = document.createElement('canvas')
    streamCanvas.width = 800
    streamCanvas.height = 600
    const ctx = streamCanvas.getContext('2d')
    ctx.fillRect(0, 0, 800, 600)
    setInterval(() => ctx.fillRect(0, 0, 1, 1), 40)
    navigator.mediaDevices.getUserMedia = async () => streamCanvas.captureStream(24)
  })
  await page.goto(process.env.KEYGESTURE_URL || 'http://127.0.0.1:8765/')
  await page.waitForSelector('#keyboard .on')
  await page.click('#synth')
  await page.waitForSelector('#synth[aria-pressed=true]')
  await page.click('#midi')
  await page.click('#connect')
  await page.selectOption('#ports', 'loop')
  await page.selectOption('#channel', '3')
  await page.waitForTimeout(200)
  assert.deepEqual(await page.evaluate(() => window.sent), [], 'demo MIDI must be opt-in')
  await page.check('#sendDemo')
  await page.click('#routing button:text("Done")')
  await page.waitForFunction(() => sent.some(b => b[0] === 0x92) && sent.some(b => b[0] === 0xb2))
  await page.click('#demo')
  await page.selectOption('#tonic', '2')
  await page.selectOption('#voicing', '3')
  const box = await page.locator('#stage').boundingBox()
  await page.mouse.move(box.x + box.width * .3, box.y + box.height * .5)
  await page.mouse.down()
  await page.waitForFunction(() => document.getElementById('gesture').textContent === '3 fingers' &&
    document.getElementById('pitch').textContent === 'F♯4')
  assert.deepEqual(await page.locator('#keyboard .on').evaluateAll(nodes => nodes.map(n => +n.dataset.pitch)), [66, 69, 73])
  await page.mouse.up()
  await page.click('#demo')
  await page.keyboard.press('Escape')
  const stopped = await page.evaluate(() => sent.length)
  assert.deepEqual(await page.evaluate(() => sent.slice(-2)), [[178, 123, 0], [178, 120, 0]])
  await page.waitForTimeout(300)
  assert.equal(await page.evaluate(() => sent.length), stopped)
  await page.click('#panic')
  await page.selectOption('#syntax', 'controls')
  await page.evaluate(() => { sent.length = 0 })
  await page.waitForFunction(() => sent.length > 3)
  assert.ok(await page.evaluate(() => sent.every(b => b[0] === 0xb2)))
  const cc = page.getByLabel('Movement CC number')
  await cc.fill('74')
  await cc.press('Enter')
  await page.waitForFunction(() => sent.some(b => b[1] === 74))
  await page.click('.macro:first-child .invert')
  await page.click('.macro:last-child .toggle')
  await page.selectOption('#syntax', 'stufen')
  await page.selectOption('#voicing', '1')
  await page.selectOption('#tonic', '0')
  await page.click('#midi')
  await page.uncheck('#sendDemo')
  await page.click('#routing button:text("Done")')
  console.log('Demo, voicing, synth, panic and MIDI routing passed')

  if (fixturePath) await showFrame('pointing_up')
  await page.click('#capture')
  await page.waitForSelector('#demo:has-text("Live")')
  if (fixturePath) {
    await page.waitForFunction(() => document.getElementById('gesture').textContent === '1 finger' &&
      document.getElementById('pitch').textContent === 'C4')
    await showFrame('fist')
    await page.waitForFunction(() => document.getElementById('gesture').textContent === '0 fingers' &&
      document.getElementById('pitch').textContent === '–')
    await showFrame('right_hands')
    await page.waitForFunction(() => document.getElementById('gesture').textContent === '10 fingers' &&
      document.getElementById('pitch').textContent === 'E5')
    await page.evaluate(() => { sent.length = 0; streamCanvas.getContext('2d').fillRect(0, 0, 800, 600) })
    await page.waitForFunction(() => sent.some(([status, note]) => status === 0x82 && note === 76))
  }
  await page.waitForSelector('#message:has-text("Show your hands")')
  await page.click('#picture')
  if (fixturePath) await showFrame('pose')
  await page.click('[data-mode=body]')
  await page.waitForSelector('#demo:has-text("Live")')
  if (fixturePath) {
    await page.waitForFunction(() => document.getElementById('gesture').textContent.includes('lean') &&
      document.querySelector('#keyboard .on'))
    await page.selectOption('#syntax', 'expansion')
    await page.waitForFunction(() => document.querySelectorAll('#keyboard .on').length === 2)
  } else {
    await page.waitForSelector('#message:has-text("Step back")')
  }
  await page.click('#capture')
  assert.equal(await page.evaluate(() => document.querySelector('video').srcObject), null)
  await page.evaluate(() => { midiAccess.outputs.clear(); midiAccess.onstatechange() })
  assert.equal(await page.locator('#midi span').innerText(), 'MIDI output')
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError') }
  })
  await page.click('#capture')
  await page.waitForSelector('#notice:has-text("permission denied")')
  console.log('MediaPipe hand and body tracking, mode changes, teardown and denial passed')
  await page.reload()
  assert.equal(await cc.inputValue(), '74')
  assert.equal(await page.locator('#synth').getAttribute('aria-pressed'), 'false')
  assert.equal(await page.locator('#sendDemo').isChecked(), false)
  assert.equal(await page.getAttribute('.macro:first-child .invert', 'aria-pressed'), 'true')
  assert.equal(await page.getAttribute('.macro:last-child .toggle', 'aria-pressed'), 'false')
  for (const width of [1440, 1024, 936, 820, 720, 390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
  assert.deepEqual(errors, [])
  console.log('Settings and responsive layout passed')
} catch (error) {
  console.error(errors, await page.locator('body').innerText())
  throw error
} finally {
  await browser.close()
}
