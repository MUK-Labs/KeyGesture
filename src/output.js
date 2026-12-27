export class Midi {
  channel = 1
  active = []
  sent = new Map()
  lastCC = -Infinity

  send(type, a, b) {
    if (!this.port || this.port.state === 'disconnected') return
    try {
      this.port.send([type + this.channel - 1, a, b])
    } catch (error) {
      this.port = null
      this.active = []
      this.onError?.(error)
    }
  }

  route(port, channel) {
    this.stop()
    this.port = port
    this.channel = channel
  }

  play(notes, velocity) {
    if (!this.port) return
    for (const n of this.active) if (!notes.includes(n)) this.send(0x80, n, 0)
    for (const n of notes) if (!this.active.includes(n)) this.send(0x90, n, velocity)
    this.active = this.port ? notes : []
  }

  controls(routes, values, time) {
    if (!this.port || time - this.lastCC < 1000 / 30) return
    this.lastCC = time
    for (const [key, { enabled, number, invert }] of Object.entries(routes)) {
      if (!enabled) continue
      const value = invert ? 127 - values[key] : values[key]
      if (this.sent.get(number) === value) continue
      this.send(0xb0, number, value)
      this.sent.set(number, value)
    }
  }

  stop(panic = false) {
    this.play([], 0)
    this.sent.clear()
    if (panic) {
      this.send(0xb0, 123, 0)
      this.send(0xb0, 120, 0)
    }
  }
}

export class Synth {
  voices = new Map()
  enabled = false

  async start() {
    this.context ??= new AudioContext()
    await this.context.resume()
    this.enabled = true
  }

  play(notes, velocity) {
    if (!this.enabled) return
    const ctx = this.context
    const now = ctx.currentTime
    for (const [pitch, { gain, osc }] of this.voices) {
      if (notes.includes(pitch)) continue
      gain.gain.cancelScheduledValues(now)
      gain.gain.setTargetAtTime(0, now, .032)
      osc.stop(now + .18)
      this.voices.delete(pitch)
    }
    for (const pitch of notes) {
      if (this.voices.has(pitch)) continue
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.value = 440 * 2 ** ((pitch - 69) / 12)
      const peak = .115 * velocity / 127
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(peak, now + .018)
      gain.gain.setTargetAtTime(peak * .5, now + .02, .22)
      osc.connect(gain).connect(ctx.destination)
      osc.start()
      this.voices.set(pitch, { gain, osc })
    }
  }

  stop() {
    this.play([], 0)
  }
}
