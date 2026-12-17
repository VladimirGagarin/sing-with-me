const DEFAULT_MODEL = 'Xenova/whisper-tiny.en'

let transcriberPromise = null
let transcriberModelId = null
let progressSink = null
const progressFiles = new Map()

export const TRANSCRIBE_LANGUAGES = [
  { id: 'en', label: 'English', model: 'Xenova/whisper-tiny.en', code: 'english' },
  { id: 'auto', label: 'Auto-detect (multilingual)', model: 'Xenova/whisper-tiny', code: null },
  { id: 'fr', label: 'French', model: 'Xenova/whisper-tiny', code: 'french' },
  { id: 'es', label: 'Spanish', model: 'Xenova/whisper-tiny', code: 'spanish' },
  { id: 'de', label: 'German', model: 'Xenova/whisper-tiny', code: 'german' },
  { id: 'it', label: 'Italian', model: 'Xenova/whisper-tiny', code: 'italian' },
  { id: 'pt', label: 'Portuguese', model: 'Xenova/whisper-tiny', code: 'portuguese' },
  { id: 'sw', label: 'Swahili', model: 'Xenova/whisper-tiny', code: 'swahili' },
  { id: 'nl', label: 'Dutch', model: 'Xenova/whisper-tiny', code: 'dutch' },
  { id: 'ja', label: 'Japanese', model: 'Xenova/whisper-tiny', code: 'japanese' },
  { id: 'ko', label: 'Korean', model: 'Xenova/whisper-tiny', code: 'korean' },
  { id: 'zh', label: 'Chinese', model: 'Xenova/whisper-tiny', code: 'chinese' },
  { id: 'ar', label: 'Arabic', model: 'Xenova/whisper-tiny', code: 'arabic' },
  { id: 'hi', label: 'Hindi', model: 'Xenova/whisper-tiny', code: 'hindi' },
  { id: 'ru', label: 'Russian', model: 'Xenova/whisper-tiny', code: 'russian' },
]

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

export async function loadTranscriber(onProgress, modelId = DEFAULT_MODEL) {
  progressSink = onProgress || null
  if (transcriberPromise && transcriberModelId === modelId) return transcriberPromise
  if (transcriberPromise && transcriberModelId !== modelId) {
    transcriberPromise = null
    progressFiles.clear()
  }
  transcriberModelId = modelId
  transcriberPromise = (async () => {
    const { pipeline, env } = await import('@huggingface/transformers')
    env.allowLocalModels = false
    env.useBrowserCache = true
    if (env.backends?.onnx?.wasm) {
      env.backends.onnx.wasm.numThreads = 1
    }
    return pipeline('automatic-speech-recognition', modelId, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (event) => {
        if (progressSink) progressSink({ ...event, overall: overallProgress(event) })
      },
    })
  })()

  try {
    return await transcriberPromise
  } catch (error) {
    transcriberPromise = null
    transcriberModelId = null
    throw error
  }
}

export async function transcribeAudio(audioFloat32, { onProgress, language, model } = {}) {
  const lang = TRANSCRIBE_LANGUAGES.find((item) => item.id === language) || TRANSCRIBE_LANGUAGES[0]
  const transcriber = await loadTranscriber(onProgress, model || lang.model)

  const options = {
    chunk_length_s: 30,
    stride_length_s: 5,
  }
  if (lang.code) options.language = lang.code
  options.task = 'transcribe'

  try {
    return await transcriber(audioFloat32, { ...options, return_timestamps: 'word' })
  } catch (error) {
    console.warn('Word-level timestamps unavailable, falling back to segments.', error)
    return transcriber(audioFloat32, { ...options, return_timestamps: true })
  }
}
