const MODEL_ID = 'Xenova/whisper-tiny.en'

let transcriberPromise = null
let progressSink = null
const progressFiles = new Map()

export function isTranscriptionSupported() {
  return typeof WebAssembly !== 'undefined' && typeof window !== 'undefined'
}

function overallProgress(event) {
  if (event?.file) {
    if (event.status === 'done') progressFiles.set(event.file, 100)
    else if (typeof event.progress === 'number') progressFiles.set(event.file, event.progress)
    else if (event.status === 'initiate') progressFiles.set(event.file, 0)
  }
  let sum = 0
  let count = 0
  for (const value of progressFiles.values()) {
    sum += value
    count += 1
  }
  return count ? sum / count : 0
}

export async function loadTranscriber(onProgress) {
  progressSink = onProgress || null
  if (!transcriberPromise) {
    transcriberPromise = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers')
      env.allowLocalModels = false
      env.useBrowserCache = true
      if (env.backends?.onnx?.wasm) {
        env.backends.onnx.wasm.numThreads = 1
      }
      return pipeline('automatic-speech-recognition', MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (event) => {
          if (progressSink) progressSink({ ...event, overall: overallProgress(event) })
        },
      })
    })()
  }

  try {
    return await transcriberPromise
  } catch (error) {
    transcriberPromise = null
    throw error
  }
}

export async function transcribeAudio(audioFloat32, { onProgress } = {}) {
  const transcriber = await loadTranscriber(onProgress)

  const options = {
    chunk_length_s: 30,
    stride_length_s: 5,
  }

  try {
    return await transcriber(audioFloat32, { ...options, return_timestamps: 'word' })
  } catch (error) {
    console.warn('Word-level timestamps unavailable, falling back to segments.', error)
    return transcriber(audioFloat32, { ...options, return_timestamps: true })
  }
}
