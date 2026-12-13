let sharedContext = null

export function getAudioContext() {
  if (!sharedContext) {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) throw new Error('Web Audio is not supported in this browser.')
    sharedContext = new Ctx()
  }
  return sharedContext
}

export async function decodeAudioFile(file) {
  const arrayBuffer = await file.arrayBuffer()
  const context = getAudioContext()
  return context.decodeAudioData(arrayBuffer.slice(0))
}

export async function resampleAudioBuffer(audioBuffer, sampleRate, channels) {
  const length = Math.max(1, Math.ceil(audioBuffer.duration * sampleRate))
  const offline = new OfflineAudioContext(channels, length, sampleRate)
  const source = offline.createBufferSource()
  source.buffer = audioBuffer
  source.connect(offline.destination)
  source.start()
  return offline.startRendering()
}

export async function toWhisperAudio(audioBuffer) {
  const resampled = await resampleAudioBuffer(audioBuffer, 16000, 1)
  return resampled.getChannelData(0).slice()
}

export function buildEnvelope(audioBuffer, hopMs = 12) {
  const sampleRate = audioBuffer.sampleRate
  const channels = audioBuffer.numberOfChannels
  const channelData = []
  for (let c = 0; c < channels; c += 1) {
    channelData.push(audioBuffer.getChannelData(c))
  }

  const hop = Math.max(1, Math.round((sampleRate * hopMs) / 1000))
  const windowSize = Math.max(hop, Math.round(sampleRate * 0.07))
  const frames = Math.max(1, Math.ceil((audioBuffer.duration * 1000) / hopMs))
  const data = new Float32Array(frames)
  let peak = 0.0001

  for (let f = 0; f < frames; f += 1) {
    const center = f * hop
    const start = Math.max(0, center - (windowSize >> 1))
    const end = Math.min(audioBuffer.length, start + windowSize)
    let sum = 0
    let count = 0
    for (let i = start; i < end; i += 2) {
      let value = 0
      for (let c = 0; c < channels; c += 1) value += channelData[c][i]
      value /= channels
      sum += value * value
      count += 1
    }
    const rms = Math.sqrt(sum / Math.max(1, count))
    data[f] = rms
    if (rms > peak) peak = rms
  }

  const gain = 1 / peak
  for (let f = 0; f < frames; f += 1) {
    data[f] = Math.min(1, Math.pow(data[f] * gain, 0.75))
  }

  return { data, hopMs, frames, duration: audioBuffer.duration }
}

export function sampleEnvelope(envelope, time) {
  if (!envelope || !envelope.frames) return 0
  const position = (Math.max(0, time) * 1000) / envelope.hopMs
  const index = Math.max(0, Math.min(envelope.frames - 1, Math.floor(position)))
  const next = Math.min(envelope.frames - 1, index + 1)
  const fraction = position - index
  return envelope.data[index] * (1 - fraction) + envelope.data[next] * fraction
}
