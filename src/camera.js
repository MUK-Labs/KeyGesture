import { bodyFrame, handsFrame } from './gestures.js'

const runtime = new URL('../node_modules/@mediapipe/tasks-vision/', import.meta.url)
const models = new URL('../models/', import.meta.url)
async function load(mode) {
  const { FilesetResolver, HandLandmarker, PoseLandmarker } = await import(new URL('vision_bundle.mjs', runtime))
  const files = await FilesetResolver.forVisionTasks(new URL('wasm', runtime).href)
  const hands = mode === 'hands'
  const asset = hands ? 'hand_landmarker.task' : 'pose_landmarker_lite.task'
  const options = {
    baseOptions: { modelAssetPath: new URL(asset, models).href },
    runningMode: 'VIDEO',
  }
  return hands
    ? HandLandmarker.createFromOptions(files, { ...options, numHands: 2 })
    : PoseLandmarker.createFromOptions(files, { ...options, numPoses: 1 })
}
const mirror = points => points.map(p => ({ ...p, x: 1 - p.x }))

export class Camera {
  generation = 0

  constructor(video, onEnd) {
    this.video = video
    this.onEnd = onEnd
  }

  async start(mode) {
    this.stop()
    const id = this.generation
    const video = this.video
    if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('Camera unavailable', 'NotSupportedError')
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false, video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 } },
    })
    if (id !== this.generation) {
      stream.getTracks().forEach(t => t.stop())
      return false
    }
    video.srcObject = stream
    stream.getVideoTracks()[0].onended = this.onEnd
    await video.play()
    if (id !== this.generation) return false
    return this.select(mode)
  }

  async select(mode) {
    const id = ++this.generation
    this.tracker?.close()
    this.tracker = null
    const tracker = await load(mode)
    if (id !== this.generation) {
      tracker.close()
      return false
    }
    this.tracker = tracker
    this.mode = mode
    this.lastVideoTime = -1
    return true
  }

  read(time) {
    const v = this.video
    if (!this.tracker || v.readyState < 2 || this.lastVideoTime === v.currentTime) return
    this.lastVideoTime = v.currentTime
    const result = this.tracker.detectForVideo(v, time)
    const aspect = v.videoWidth / v.videoHeight
    const frame = this.mode === 'hands'
      ? handsFrame(result.landmarks.map((points, i) => ({ points: mirror(points), world: result.worldLandmarks[i] })), aspect)
      : bodyFrame(result.landmarks[0] && mirror(result.landmarks[0]), aspect)
    return { frame, aspect }
  }

  stop() {
    this.generation++
    this.video.srcObject?.getTracks().forEach(t => t.stop())
    this.video.srcObject = null
    this.tracker?.close()
    this.tracker = null
  }
}
