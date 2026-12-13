import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import { resampleAudioBuffer } from './audio'

const WIDTH = 1280
const HEIGHT = 720
const FPS = 30
const VIDEO_BITRATE = 3_000_000
const AUDIO_SAMPLE_RATE = 48000
const AUDIO_BITRATE = 160_000

const AVC_CANDIDATES = ['avc1.42001f', 'avc1.4d001f', 'avc1.64001f']

export function canExportMp4() {
  return (
    typeof window !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof AudioData !== 'undefined' &&
    typeof OfflineAudioContext !== 'undefined'
  )
}

async function pickVideoCodec() {
  for (const codec of AVC_CANDIDATES) {
    try {
      const result = await VideoEncoder.isConfigSupported({
        codec,
        width: WIDTH,
        height: HEIGHT,
        bitrate: VIDEO_BITRATE,
        framerate: FPS,
      })
      if (result.supported) return codec
    } catch {
      // try the next codec
    }
  }
  return null
}

async function pickAudioCodec(channels) {
  const candidates = [
    { codec: 'mp4a.40.2', muxer: 'aac' },
    { codec: 'opus', muxer: 'opus' },
  ]
  for (const candidate of candidates) {
    try {
      const result = await AudioEncoder.isConfigSupported({
        codec: candidate.codec,
        sampleRate: AUDIO_SAMPLE_RATE,
        numberOfChannels: channels,
        bitrate: AUDIO_BITRATE,
      })
      if (result.supported) return candidate
    } catch {
      // try the next codec
    }
  }
  return null
}

function waitForQueue(encoder, limit, signal) {
  return new Promise((resolve, reject) => {
    const check = () => {
      if (signal?.aborted) {
        reject(new DOMException('Export cancelled', 'AbortError'))
        return
      }
      if (encoder.encodeQueueSize <= limit) {
        resolve()
        return
      }
      setTimeout(check, 4)
    }
    check()
  })
}

function nextTick() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

export async function exportMp4({ audioBuffer, scene, duration, filename = 'sing-along.mp4', signal, onProgress }) {
  if (!canExportMp4()) {
    throw new Error('This browser cannot encode MP4 files. Please use a recent Chrome or Edge on desktop.')
  }
  if (!scene) throw new Error('The sing-along scene is not ready yet.')
  if (!duration || duration <= 0) throw new Error('The audio has no playable duration.')

  const videoCodec = await pickVideoCodec()
  if (!videoCodec) throw new Error('H.264 video encoding is not available in this browser.')

  const channels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels))
  const audioCodec = await pickAudioCodec(channels)
  if (!audioCodec) throw new Error('Audio encoding is not available in this browser.')

  onProgress?.(0.02, 'Rendering audio…')

  const renderBuffer = await resampleAudioBuffer(audioBuffer, AUDIO_SAMPLE_RATE, channels)

  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d', { alpha: false })

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: WIDTH, height: HEIGHT, frameRate: FPS },
    audio: { codec: audioCodec.muxer, numberOfChannels: channels, sampleRate: AUDIO_SAMPLE_RATE },
    fastStart: 'in-memory',
  })

  let failure = null

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (error) => {
      failure = error
    },
  })
  audioEncoder.configure({
    codec: audioCodec.codec,
    sampleRate: AUDIO_SAMPLE_RATE,
    numberOfChannels: channels,
    bitrate: AUDIO_BITRATE,
  })

  const channelData = []
  for (let c = 0; c < channels; c += 1) channelData.push(renderBuffer.getChannelData(c))
  const blockSize = 4800

  try {
    for (let offset = 0; offset < renderBuffer.length; offset += blockSize) {
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError')
      const frames = Math.min(blockSize, renderBuffer.length - offset)
      const data = new Float32Array(frames * channels)
      for (let c = 0; c < channels; c += 1) {
        data.set(channelData[c].subarray(offset, offset + frames), c * frames)
      }
      const audioData = new AudioData({
        format: 'f32-planar',
        sampleRate: AUDIO_SAMPLE_RATE,
        numberOfFrames: frames,
        numberOfChannels: channels,
        timestamp: Math.round((offset / AUDIO_SAMPLE_RATE) * 1_000_000),
        data,
      })
      audioEncoder.encode(audioData)
      audioData.close()
      if (audioEncoder.encodeQueueSize > 24) await waitForQueue(audioEncoder, 24, signal)
    }
    await audioEncoder.flush()
    if (failure) throw failure
  } finally {
    audioEncoder.close()
  }

  onProgress?.(0.08, 'Rendering video…')

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (error) => {
      failure = error
    },
  })
  videoEncoder.configure({
    codec: videoCodec,
    width: WIDTH,
    height: HEIGHT,
    bitrate: VIDEO_BITRATE,
    framerate: FPS,
  })

  const totalFrames = Math.max(1, Math.ceil(duration * FPS))
  const frameDuration = Math.round(1_000_000 / FPS)

  try {
    for (let frameIndex = 0; frameIndex < totalFrames; frameIndex += 1) {
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError')
      if (failure) throw failure

      const time = Math.min(duration, frameIndex / FPS)
      scene.draw(ctx, time, time)

      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(time * 1_000_000),
        duration: frameDuration,
      })
      videoEncoder.encode(frame, { keyFrame: frameIndex % (FPS * 2) === 0 })
      frame.close()

      if (videoEncoder.encodeQueueSize > 8) await waitForQueue(videoEncoder, 8, signal)
      if (frameIndex % 12 === 0) {
        onProgress?.(0.08 + (frameIndex / totalFrames) * 0.9, 'Rendering video…')
        await nextTick()
      }
    }
    await videoEncoder.flush()
    if (failure) throw failure
  } finally {
    videoEncoder.close()
  }

  onProgress?.(0.99, 'Packaging MP4…')
  muxer.finalize()

  const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 4000)

  onProgress?.(1, 'Done!')
  return blob
}
