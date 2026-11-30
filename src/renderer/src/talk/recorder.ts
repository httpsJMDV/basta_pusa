// Records one thing said into the mic. It listens to the noise level for a moment first, notices
// when speech starts, and stops on its own after a short pause, so there is no button to hold.

export type StopReason = 'pause' | 'silence' | 'max' | 'stopped' | 'cancelled'

export interface Recorder {
  /** Stop now and keep what was said (the hotkey pressed again). */
  stop(): void
  /** Stop now and throw it away. */
  cancel(): void
}

const TICK_MS = 50
const CALIBRATE_MS = 300 // the room's noise level, before anyone speaks
const SPEECH_AFTER_MS = 150 // this much sound above the noise counts as speech
const PAUSE_MS = 1100 // this much quiet after speech ends the recording
const NOTHING_AFTER_MS = 5000 // no speech at all by now: give up
const MAX_MS = 12_000

export async function record(opts: {
  onLevel: (level: number) => void
  onSpeech: () => void
  onDone: (audio: { bytes: Uint8Array; mime: string } | null, why: StopReason) => void
}): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1
    }
  })
  const ctx = new AudioContext()
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  ctx.createMediaStreamSource(stream).connect(analyser)
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
    ? 'audio/webm;codecs=opus'
    : 'audio/webm'
  const recorder = new MediaRecorder(stream, { mimeType: mime })
  const chunks: Blob[] = []
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }
  recorder.start(100)

  const samples = new Float32Array(analyser.fftSize)
  const started = performance.now()
  let noise = 0
  let noiseCount = 0
  let loudMs = 0
  let quietMs = 0
  let heardSpeech = false
  let finished = false

  const finish = (why: StopReason): void => {
    if (finished) return
    finished = true
    clearInterval(timer)
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
      const keep =
        why !== 'cancelled' &&
        (heardSpeech || (why === 'stopped' && performance.now() - started > 600))
      if (!keep) return opts.onDone(null, why)
      const blob = new Blob(chunks, { type: mime.split(';')[0] })
      opts.onDone({ bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type }, why)
    }
    recorder.stop()
  }

  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples)
    let sum = 0
    for (const v of samples) sum += v * v
    const rms = Math.sqrt(sum / samples.length)
    opts.onLevel(Math.min(1, rms * 9))
    const t = performance.now() - started
    if (t < CALIBRATE_MS) {
      noise = (noise * noiseCount + rms) / ++noiseCount
      return
    }
    const threshold = Math.max(noise * 2.2, 0.012)
    if (rms > threshold) {
      loudMs += TICK_MS
      quietMs = 0
      if (!heardSpeech && loudMs >= SPEECH_AFTER_MS) {
        heardSpeech = true
        opts.onSpeech()
      }
    } else {
      quietMs += TICK_MS
      if (!heardSpeech) loudMs = Math.max(0, loudMs - TICK_MS)
    }
    if (heardSpeech && quietMs >= PAUSE_MS) finish('pause')
    else if (!heardSpeech && t >= NOTHING_AFTER_MS) finish('silence')
    else if (t >= MAX_MS) finish('max')
  }, TICK_MS)

  return { stop: () => finish('stopped'), cancel: () => finish('cancelled') }
}
