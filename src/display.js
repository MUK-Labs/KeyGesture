import { noteName } from './music.js'

const handBones = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 13, 17, 0],
  [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]]
const poseBones = [[15, 13, 11, 12, 14, 16], [11, 23, 24, 12], [23, 25, 27, 31], [24, 26, 28, 32]]
const colors = ['#ff7848', '#64dace']

function size(canvas) {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  const ratio = Math.min(devicePixelRatio, 2)
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
  }
  const ctx = canvas.getContext('2d')
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, width, height)
  return { ctx, width, height }
}

function circle(ctx, p, radius, fill, stroke, weight = 1) {
  ctx.beginPath()
  ctx.arc(p.x, p.y, radius, 0, Math.PI * 2)
  if (fill) {
    ctx.fillStyle = fill
    ctx.fill()
  }
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = weight
    ctx.stroke()
  }
}

function lines(ctx, points, paths, color, weight) {
  ctx.beginPath()
  for (const path of paths) {
    let move = true
    for (const index of path) {
      const p = points[index]
      if (!p || p.visibility < .5) move = true
      else {
        if (move) ctx.moveTo(p.x, p.y)
        else ctx.lineTo(p.x, p.y)
        move = false
      }
    }
  }
  ctx.strokeStyle = color
  ctx.lineWidth = weight
  ctx.stroke()
}

function drawSkeleton(ctx, points, pose, color, up, history) {
  const paths = pose ? poseBones : handBones
  const tips = pose ? [15, 16] : [4, 8, 12, 16, 20]
  const vertices = new Set(paths.flat())
  ctx.lineJoin = ctx.lineCap = 'round'

  // Echoes are previous landmark positions, so they stop moving when the player does.
  for (let i = 0; i < history.length; i += 2) {
    ctx.globalAlpha = .12 * (i / history.length) ** 2
    lines(ctx, history[i], paths, color, 1)
  }
  const trail = [...history, points]
  for (let i = 1; i < trail.length; i++) {
    ctx.globalAlpha = .48 * (i / trail.length) ** 2
    const prev = trail[i - 1]
    for (const j of tips) lines(ctx, [prev[j], trail[i][j]], [[0, 1]], color, 1.4)
  }
  ctx.globalAlpha = 1
  const palm = pose ? [11, 12, 24, 23] : [0, 1, 5, 9, 13, 17]
  ctx.beginPath()
  palm.forEach(i => ctx.lineTo(points[i].x, points[i].y))
  ctx.closePath()
  ctx.fillStyle = color + '19'
  ctx.fill()
  lines(ctx, points, pose ? [[11, 24], [12, 23]] : [[1, 5], [0, 9], [0, 13]], color + '6b', 1)
  if (pose && points[0].visibility >= .5) {
    const radius = Math.max(6, Math.hypot(points[11].x - points[12].x, points[11].y - points[12].y) * .28)
    circle(ctx, points[0], radius, color + '22', color, 2)
    circle(ctx, points[0], 3, color)
  }
  ctx.shadowBlur = 12
  ctx.shadowColor = color + '66'
  lines(ctx, points, paths, color, pose ? 3 : 2.4)
  ctx.shadowBlur = 0
  for (const i of vertices) {
    const p = points[i]
    if (p.visibility < .5) continue
    const tip = tips.indexOf(i)
    if (tip !== -1 && (pose || up[tip])) {
      circle(ctx, p, 16, color + '18')
      circle(ctx, p, 10, color + '28', color + 'aa')
      circle(ctx, p, 5.3, color, '#ffffffcf', 1.4)
    } else {
      circle(ctx, p, i === 0 || pose ? 5 : 3.7, '#202322', color, 2)
    }
  }
}

export class Stage {
  history = []
  last = 0
  constructor(canvas, video) {
    this.canvas = canvas
    this.video = video
  }

  draw(frame, aspect, camera, now) {
    const { ctx, width, height } = size(this.canvas)
    const w = Math.min(width, height * aspect)
    const h = w / aspect
    ctx.translate((width - w) / 2, (height - h) / 2)
    if (camera && this.video.readyState >= 2) {
      ctx.save()
      ctx.translate(w, 0)
      ctx.scale(-1, 1)
      ctx.globalAlpha = .65
      ctx.drawImage(this.video, 0, 0, w, h)
      ctx.restore()
    }
    const pose = !!frame?.points
    const groups = frame ? pose ? [frame.points] : frame.parts.map(p => p.points) : []
    if (this.history.length !== groups.length) this.history = groups.map(() => [])
    groups.forEach((group, i) => {
      const points = group.map(p => ({ x: p.x * w, y: p.y * h, visibility: p.visibility }))
      const history = this.history[i]
      drawSkeleton(ctx, points, pose, colors[i], frame.parts[i]?.up, history)
      if (now - this.last > 30) {
        history.push(points)
        if (history.length > 21) history.shift()
      }
    })
    if (now - this.last > 30) this.last = now
  }
}

export function drawCurve(canvas, history, enabled) {
  const { ctx, width, height } = size(canvas)
  const color = enabled ? '#f3582a' : '#96968f'
  const fill = ctx.createLinearGradient(0, 0, 0, height)
  fill.addColorStop(0, color + '4a')
  fill.addColorStop(1, color + '05')
  const x = i => width * i / (history.length - 1)
  const y = v => height - 2 - v / 127 * (height - 5)
  ctx.beginPath()
  history.forEach((v, i) => ctx.lineTo(x(i), y(v)))
  ctx.strokeStyle = color
  ctx.lineWidth = 1.8
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.lineTo(width, height)
  ctx.lineTo(0, height)
  ctx.fillStyle = fill
  ctx.fill()
}

export function drawKeyboard(element, notes, root, octaveSpan) {
  const black = [1, 3, 6, 8, 10]
  const start = Math.floor(root / 12) * 12
  const end = Math.min(127, start + octaveSpan * 12)
  const range = start + ':' + end
  if (element.dataset.range !== range) {
    element.dataset.range = range
    element.replaceChildren()
    let white = 0
    for (let n = start; n <= end; n++) {
      const sharp = black.includes(n % 12)
      const key = document.createElement('span')
      key.dataset.pitch = n
      key.title = noteName(n)
      if (sharp) {
        key.className = 'black'
        key.style.left = 'calc(' + white + ' * var(--key))'
      } else {
        white++
        if (n % 12 === 0) key.textContent = key.title
      }
      element.append(key)
    }
    element.style.setProperty('--key', 100 / white + '%')
  }
  for (const key of element.children) key.classList.toggle('on', notes.includes(Number(key.dataset.pitch)))
}
