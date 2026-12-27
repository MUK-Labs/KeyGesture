import { clamp, macros, MacroFilter } from './gestures.js'
import { pitches, noteName, scales, syntaxes, notesFor, NoteGate, keyboardSpan, Downbeat } from './music.js'
import { Midi, Synth } from './output.js'
import { Camera } from './camera.js'
import { simulate } from './demo.js'
import { Stage, drawCurve, drawKeyboard } from './display.js'

const $ = id => document.getElementById(id)
const pressed = (element, value) => element.setAttribute('aria-pressed', value)
const midi = new Midi()
const synth = new Synth()
const video = document.querySelector('video')
const stage = new Stage($('stage'), video)
const camera = new Camera(video, () => endCamera('The camera disconnected.'))
const filter = new MacroFilter()
const fields = ['tonic', 'scale', 'octave', 'voicing', 'hold', 'smoothing', 'channel']
const routes = {}
const meters = {}
const syntaxByMode = { hands: 'stufen', body: 'lift' }
let mode = 'hands'
let settings, gate, beat, access, noticeTimer
let source = 'demo'
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches
let suspended = false
let manual = null
let showVideo = true
let elapsed = .65
let lastTime = 0
let lastSeen = 0
let lastCurve = 0
let lastNotes = ''
let stale = false
let cameraRequest = 0

function notify(text) {
  $('notice').textContent = text
  $('notice').hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => { $('notice').hidden = true }, 5600)
}

function save() {
  const values = Object.fromEntries(fields.map(key => [key, $(key).value]))
  try {
    localStorage.setItem('keygesture-v1', JSON.stringify({ mode, syntaxByMode, values, routes }))
  } catch { /* Controls also work without storage. */ }
}

function restore() {
  let prefs
  try { prefs = JSON.parse(localStorage.getItem('keygesture-v1')) } catch { return }
  if (!prefs) return
  if (prefs.mode === 'body') mode = 'body'
  for (const key of Object.keys(syntaxByMode)) {
    const syntax = prefs.syntaxByMode?.[key]
    if (Object.hasOwn(syntaxes[key], syntax)) syntaxByMode[key] = syntax
  }
  for (const key of fields) {
    const el = $(key)
    const value = prefs.values?.[key]
    if (value && (el.type === 'range' || [...el.options].some(o => o.value === value))) el.value = value
  }
  for (const key of Object.keys(macros)) {
    const route = prefs.routes?.[key]
    if (route && Number.isInteger(route.number) && route.number >= 0 && route.number <= 119) {
      routes[key] = { enabled: !!route.enabled, invert: !!route.invert, number: route.number }
    }
  }
}

function slider(id) {
  const input = $(id)
  const update = () => {
    input.style.setProperty('--fill', input.value / input.max * 100 + '%')
    const value = input.value + ' ms'
    document.querySelector('output[for=' + id + ']').value = value
    input.setAttribute('aria-valuetext', value)
  }
  input.oninput = update
  input.onchange = save
  update()
}

function makeMacro(key, index) {
  const [name, description] = macros[key]
  const route = routes[key] ??= { number: 20 + index, enabled: true, invert: false }
  const node = $('macro').content.firstElementChild.cloneNode(true)
  const toggle = node.querySelector('.toggle')
  const input = node.querySelector('input')
  const invert = node.querySelector('.invert')
  node.querySelector('.macroLabel').textContent = name
  toggle.title = description + '. Toggle CC output.'
  pressed(toggle, route.enabled)
  toggle.onclick = () => {
    route.enabled = !route.enabled
    pressed(toggle, route.enabled)
    midi.sent.delete(route.number)
    save()
  }
  invert.title = 'Invert ' + name.toLowerCase()
  invert.setAttribute('aria-label', invert.title)
  pressed(invert, route.invert)
  invert.onclick = () => {
    route.invert = !route.invert
    pressed(invert, route.invert)
    meters[key].history = meters[key].history.map(v => 127 - v)
    save()
  }
  input.value = route.number
  input.setAttribute('aria-label', name + ' CC number')
  input.onfocus = () => input.select()
  input.onkeydown = e => { if (e.key === 'Enter') input.blur() }
  input.onchange = () => {
    const number = input.valueAsNumber
    if (!Number.isInteger(number) || number < 0 || number > 119) {
      notify('Use a CC number between 0 and 119.')
    } else if (Object.values(routes).some(r => r !== route && r.number === number)) {
      notify('CC ' + number + ' is already assigned. Choose a different number.')
    } else {
      midi.sent.clear()
      route.number = number
      save()
    }
    input.value = route.number
  }
  meters[key] = { output: node.querySelector('output'), canvas: node.querySelector('canvas'), history: [] }
  $('macros').append(node)
}

function addValues(values, render) {
  for (const [key, { history, output, canvas }] of Object.entries(meters)) {
    const { enabled, invert } = routes[key]
    const v = values ? (invert ? 127 - values[key] : values[key]) : 0
    history.push(v)
    if (history.length > 100) history.shift()
    if (render) {
      output.value = values ? v : '–'
      drawCurve(canvas, history, enabled)
    }
  }
}

function macroValues(frame, now, aspect) {
  const normalized = filter.update(frame, now, aspect, Number($('smoothing').value))
  return Object.fromEntries(Object.entries(normalized).map(([k, v]) => [k, Math.round(v * 127)]))
}

function showNotes(notes) {
  const signature = notes.join() + ':' + settings.root + ':' + settings.voices + ':' + settings.syntax + ':' + settings.scale
  if (lastNotes === signature) return
  lastNotes = signature
  $('pitch').textContent = notes.length ? noteName(notes[0]) : '–'
  $('midiNotes').textContent = notes.length ? 'MIDI ' + notes[0] : 'MIDI —'
  drawKeyboard($('keyboard'), notes, settings.root, keyboardSpan(settings))
}

function release(panic = false) {
  midi.stop(panic)
  synth.stop()
  gate = new NoteGate()
  beat = new Downbeat()
  showNotes([])
}

function resetTracking() {
  release()
  filter.reset()
  lastSeen = 0
  stale = false
  stage.history = []
  manual = null
}

function configure() {
  settings = {
    mode, syntax: $('syntax').value,
    scale: $('scale').value,
    root: Number($('tonic').value) + (1 + Number($('octave').value)) * 12,
    voices: Number($('voicing').value),
  }
  syntaxByMode[mode] = settings.syntax
  $('description').textContent = syntaxes[mode][settings.syntax].help
  $('hold').disabled = settings.syntax === 'downbeat'
  $('music').disabled = settings.syntax === 'controls'
  resetTracking()
  save()
}

function chooseMode() {
  for (const button of $('mode').children) pressed(button, mode === button.dataset.mode)
  $('syntax').replaceChildren()
  for (const [key, syntax] of Object.entries(syntaxes[mode])) $('syntax').add(new Option(syntax.name, key))
  $('syntax').value = syntaxByMode[mode]
  configure()
  if (source === 'demo') {
    // Seed the graph with the preceding seconds of the same simulated performance.
    const aspect = $('stage').clientWidth / $('stage').clientHeight
    for (let i = 100; i > 0; i--) {
      const t = elapsed - i * .05
      const frame = simulate(t, mode, settings.syntax, aspect, null)
      addValues(macroValues(frame, performance.now() - 50 * i, aspect), false)
    }
  }
}

function showMessage(message) {
  if ($('message').textContent === message) return
  $('message').textContent = message
  $('message').hidden = !message
}

function sourceUI() {
  const demo = source === 'demo'
  const live = source === 'live'
  $('view').classList.toggle('live', !demo)
  $('demo').disabled = !demo
  $('demo').querySelector('span').textContent = demo ? 'Demo' : live ? 'Live' : 'Starting'
  $('demo').querySelector('svg').style.display = demo ? '' : 'none'
  $('demo').querySelector('use').setAttribute('href', paused ? '#play' : '#pause')
  $('demo').title = demo ? (paused ? 'Run demo' : 'Pause demo') : ''
  $('picture').hidden = !live
  $('capture').querySelector('span').textContent = demo ? 'Start camera' : live ? 'Stop camera' : 'Cancel'
  for (const button of $('mode').children) button.disabled = source === 'loading'
  if (demo) {
    showMessage('')
    $('stage').title = 'Drag to try a gesture'
  } else $('stage').title = ''
}

function endCamera(message) {
  cameraRequest++
  camera.stop()
  source = 'demo'
  paused = true
  resetTracking()
  sourceUI()
  if (message) notify(message)
}

async function startCamera(change = false) {
  const request = ++cameraRequest
  source = 'loading'
  sourceUI()
  resetTracking()
  $('gesture').textContent = ''
  stage.draw(null, 1, false, 0)
  showMessage(change ? 'Switching tracker…' : 'Starting camera…')
  try {
    const ready = await (change ? camera.select(mode) : camera.start(mode))
    if (!ready) return
    source = 'live'
    sourceUI()
    showMessage('Looking for ' + (mode === 'hands' ? 'hands…' : 'a pose…'))
  } catch (error) {
    if (request !== cameraRequest) return
    const reasons = {
      NotSupportedError: 'Camera access needs HTTPS or localhost in a supported browser.',
      NotAllowedError: 'Camera permission denied. Allow camera access for this site and try again.',
      NotFoundError: 'No camera found. You can still play the demo.',
      NotReadableError: 'Camera unavailable. Check whether another app is using it.',
    }
    endCamera(reasons[error.name] ?? 'Could not load tracking. Check the local MediaPipe installation and models.')
    console.warn(error)
  }
}

function panic() {
  suspended = !suspended
  release(suspended)
  $('panic').classList.toggle('active', suspended)
  $('panic').querySelector('span').textContent = suspended ? 'Resume' : 'Panic'
  $('panic').title = suspended ? 'Resume output' : 'Stop notes and suspend output (Esc)'
}

function setRoute() {
  const port = access?.outputs.get($('ports').value)
  midi.route(port, Number($('channel').value))
  $('midi').classList.toggle('active', !!port)
  $('midi').querySelector('span').textContent = port?.name || 'MIDI output'
  save()
}

function listPorts() {
  const ports = [...access.outputs.values()].filter(p => p.state !== 'disconnected')
  const current = midi.port?.id
  $('ports').replaceChildren(new Option('Off', ''))
  for (const port of ports) $('ports').add(new Option(port.name || port.id, port.id))
  if (current && ports.some(p => p.id === current)) $('ports').value = current
  else if (current) {
    setRoute()
    notify('MIDI output disconnected.')
  }
  $('midiStatus').textContent = ports.length ? '' : 'No MIDI outputs detected. Connect a device or enable a virtual MIDI bus.'
}

$('connect').onclick = async () => {
  if (!navigator.requestMIDIAccess) {
    $('midiStatus').textContent = 'Web MIDI is unavailable here. Try Chrome on localhost or HTTPS.'
    return
  }
  try {
    access = await navigator.requestMIDIAccess({ sysex: false })
    access.onstatechange = listPorts
    listPorts()
    $('connect').hidden = true
  } catch {
    $('midiStatus').textContent = 'MIDI access was denied. Check the MIDI permission for this site.'
  }
}
midi.onError = () => {
  $('ports').value = ''
  setRoute()
  notify('Could not send MIDI. Reconnect your device.')
}
$('ports').onchange = $('channel').onchange = setRoute
$('sendDemo').onchange = () => midi.stop()
$('midi').onclick = () => $('routing').showModal()
$('guide').onclick = () => $('instructions').showModal()
$('synth').onclick = async () => {
  if (synth.enabled) {
    synth.stop()
    synth.enabled = false
  } else {
    try { await synth.start() } catch { notify('Audio unavailable in this browser.') }
  }
  pressed($('synth'), synth.enabled)
}
$('capture').onclick = () => source === 'demo' ? startCamera() : endCamera()
$('picture').onclick = () => {
  showVideo = !showVideo
  pressed($('picture'), showVideo)
}
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await $('instrument').requestFullscreen()
  } catch { notify('Fullscreen is unavailable in this browser.') }
}
$('demo').onclick = () => {
  paused = !paused
  release()
  sourceUI()
}
$('panic').onclick = panic
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.querySelector('dialog[open]') && !suspended) panic()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (source !== 'demo') endCamera()
    else resetTracking()
  }
})
window.addEventListener('pagehide', () => {
  if (source !== 'demo') endCamera()
  else release()
})

for (const button of $('mode').children) button.onclick = () => {
  if (mode === button.dataset.mode) return
  mode = button.dataset.mode
  chooseMode()
  if (source === 'live') startCamera(true)
}
for (const key of ['syntax', 'tonic', 'scale', 'octave', 'voicing']) $(key).onchange = configure

function drag(event) {
  const bounds = $('stage').getBoundingClientRect()
  manual = { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp((event.clientY - bounds.top) / bounds.height) }
}
$('stage').onpointerdown = e => {
  if (source !== 'demo') return
  if (paused) release()
  $('stage').setPointerCapture(e.pointerId)
  drag(e)
}
$('stage').onpointermove = e => { if (manual) drag(e) }
$('stage').onlostpointercapture = () => {
  manual = null
  if (paused) release()
}

function frameLabel(frame) {
  if (mode === 'hands') return frame.fingers + (frame.fingers === 1 ? ' finger' : ' fingers')
  const angle = Math.round((frame.tilt - .5) * 90)
  return Math.abs(angle) + '° lean' + (angle < 0 ? ' left' : angle ? ' right' : '')
}

function update(frame, aspect, now) {
  const demo = source === 'demo'
  stage.draw(frame, aspect, !demo && showVideo, now)
  if (!frame) {
    $('gesture').textContent = ''
    return
  }
  stale = false
  lastSeen = now
  showMessage('')
  const label = frameLabel(frame)
  if ($('gesture').textContent !== label) $('gesture').textContent = label
  const values = macroValues(frame, now, aspect)
  if (now - lastCurve >= 50) {
    addValues(values, true)
    lastCurve = now
  }
  if (suspended) return
  const hit = settings.syntax === 'downbeat' ? beat.update(frame.parts, now) : null
  const notes = hit ? notesFor(hit, settings) : gate.update(notesFor(frame, settings), now, Number($('hold').value))
  showNotes(notes)
  if (demo && paused && !manual) return
  const velocity = hit?.velocity || 66 + Math.round(values.movement * .45)
  synth.play(notes, velocity)
  if (!demo || $('sendDemo').checked) {
    midi.play(notes, velocity)
    midi.controls(routes, values, now)
  }
}

function tick(now) {
  requestAnimationFrame(tick)
  if (document.hidden || source === 'loading' || now - lastTime < 28) return
  const dt = Math.min(80, now - lastTime) / 1000
  lastTime = now
  if (source === 'demo') {
    if (!paused && !manual) elapsed += dt
    const aspect = $('stage').clientWidth / $('stage').clientHeight
    update(simulate(elapsed, mode, settings.syntax, aspect, manual), aspect, now)
  } else {
    try {
      const result = camera.read(now)
      if (result) update(result.frame, result.aspect, now)
    } catch (error) {
      console.warn(error)
      endCamera('Tracking stopped. Try restarting the camera.')
      return
    }
    if (!stale && now - lastSeen > 220) {
      stale = true
      release()
      filter.reset()
      addValues(null, true)
      showMessage(mode === 'hands' ? 'Show your hands' : 'Step back to show shoulders and hips')
    }
  }
}

pitches.forEach((name, i) => $('tonic').add(new Option(name, i)))
for (const scale of Object.keys(scales)) $('scale').add(new Option(scale, scale))
for (let i = 1; i <= 6; i++) $('octave').add(new Option(i, i))
$('octave').value = '4'
for (let i = 1; i <= 16; i++) $('channel').add(new Option(i, i))
restore()
slider('hold')
slider('smoothing')
Object.keys(macros).forEach(makeMacro)
chooseMode()
sourceUI()
requestAnimationFrame(tick)
