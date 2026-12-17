import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Stage from './components/Stage'
import TimingPanel from './components/TimingPanel'
import CoffeePanel from './components/CoffeePanel'
import { buildEnvelope, decodeAudioFile, toWhisperAudio } from './lib/audio'
import { buildLines, cleanTranscript, parseLrc, retimeWords, wordsFromChunks, wordsFromText } from './lib/lyrics'
import { transcribeAudio, isTranscriptionSupported, loadTranscriber, TRANSCRIBE_LANGUAGES } from './lib/transcribe'
import { clearSession, loadSession, saveSession } from './lib/session'
import './App.css'

const AUDIO_PATTERN = /\.(mp3|wav|m4a|aac|ogg|oga|opus|flac|webm|mp4|mpeg|mpga)$/i
const THEME_KEY = 'bb-theme'
const THEME_COLORS_KEY = 'bb-theme-colors'
const THEMES = [
  { id: 'default', name: 'Default', locked: true, colors: ['#ff5fa2', '#a855f7', '#43e8ff'] },
  { id: 'sunset', name: 'Sunset', locked: false, colors: ['#ff8a5b', '#ff3d81', '#a855f7'] },
  { id: 'ocean', name: 'Ocean', locked: false, colors: ['#34d399', '#22d3ee', '#6366f1'] },
  { id: 'aurora', name: 'Aurora', locked: false, colors: ['#a3e635', '#22d3ee', '#a855f7'] },
]

const BOUNCER_EMOJIS = [
  { char: '😀', label: 'Happy' },
  { char: '😄', label: 'Grin' },
  { char: '😊', label: 'Smile' },
  { char: '😍', label: 'Love' },
  { char: '🥰', label: 'Adore' },
  { char: '😂', label: 'Laugh' },
  { char: '🤩', label: 'Star eyes' },
  { char: '😎', label: 'Cool' },
  { char: '🥳', label: 'Party' },
  { char: '😺', label: 'Cat' },
  { char: '❤️', label: 'Heart' },
  { char: '💖', label: 'Sparkle heart' },
  { char: '⭐', label: 'Star' },
  { char: '🌟', label: 'Glow' },
  { char: '✨', label: 'Sparkles' },
  { char: '❄️', label: 'Snowflake' },
  { char: '🔥', label: 'Fire' },
  { char: '🎵', label: 'Music' },
  { char: '🎶', label: 'Notes' },
  { char: '🎸', label: 'Guitar' },
  { char: '🌈', label: 'Rainbow' },
  { char: '🦋', label: 'Butterfly' },
  { char: '🍀', label: 'Clover' },
  { char: '🚀', label: 'Rocket' },
]

const FONT_OPTIONS = [
  { id: 'outfit', label: 'Outfit', family: "'Outfit', 'Segoe UI', system-ui, -apple-system, sans-serif" },
  { id: 'system', label: 'System', family: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
  { id: 'serif', label: 'Serif', family: "Georgia, 'Times New Roman', serif" },
  { id: 'mono', label: 'Mono', family: "'Cascadia Mono', 'Consolas', 'Courier New', monospace" },
  { id: 'rounded', label: 'Rounded', family: "'Trebuchet MS', 'Segoe UI', system-ui, sans-serif" },
  { id: 'display', label: 'Display', family: "'Arial Black', 'Impact', 'Segoe UI', sans-serif" },
]

const CASE_OPTIONS = [
  { id: 'default', label: 'As typed', sample: 'Aa' },
  { id: 'upper', label: 'UPPER', sample: 'AA' },
  { id: 'lower', label: 'lower', sample: 'aa' },
  { id: 'title', label: 'Title', sample: 'Aa' },
]

function hexToRgba(hex, alpha) {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value
  const num = Number.parseInt(full, 16)
  const r = (num >> 16) & 255
  const g = (num >> 8) & 255
  const b = num & 255
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function isAudioFile(file) {
  return Boolean(file) && (file.type.startsWith('audio/') || AUDIO_PATTERN.test(file.name))
}

function lineGroupsFromText(text, words) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').map((l) => l.trim()).filter(Boolean)
  const counts = lines.map((l) => l.split(/\s+/).filter(Boolean).length).filter((n) => n > 0)
  const total = counts.reduce((sum, n) => sum + n, 0)
  if (!counts.length || total !== words.length) return null
  let start = 0
  return counts.map((count) => {
    const group = { start, count }
    start += count
    return group
  })
}

function splitLyricLines(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function syncWordsToText(text, previousWords, duration) {
  const tokens = splitLyricLines(text).flatMap((line) => line.split(/\s+/).filter(Boolean))
  if (!tokens.length) return []

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : Math.max(1, previousWords.length * 0.4)
  let prefixEnd = 0
  let suffixStart = previousWords.length
  while (
    prefixEnd < tokens.length &&
    suffixStart > prefixEnd &&
    tokens[prefixEnd] === previousWords[prefixEnd]?.text
  ) prefixEnd += 1
  while (
    suffixStart > prefixEnd &&
    tokens[suffixStart - 1] === previousWords[suffixStart - 1]?.text
  ) suffixStart -= 1

  const next = []
  let cursor = 0
  for (let i = 0; i < prefixEnd; i += 1) {
    const word = previousWords[i]
    next.push({ ...word, text: tokens[i] })
    cursor = Math.max(cursor, word.end ?? word.start)
  }

  for (let i = prefixEnd; i < suffixStart; i += 1) {
    const start = Math.min(safeDuration - 0.08, cursor)
    const end = Math.min(safeDuration, Math.max(start + 0.12, start + 0.34))
    next.push({ text: tokens[i], start, end })
    cursor = end
  }

  for (let i = suffixStart; i < tokens.length; i += 1) {
    const word = previousWords[i - (tokens.length - suffixStart)]
    next.push({ ...word, text: tokens[i] })
  }
  return next
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds)) return '—'
  const minutes = Math.floor(seconds / 60)
  const rest = String(Math.floor(seconds % 60)).padStart(2, '0')
  return `${minutes}:${rest}`
}

function App() {
  const [audioFile, setAudioFile] = useState(null)
  const [audioUrl, setAudioUrl] = useState('')
  const [audioBuffer, setAudioBuffer] = useState(null)
  const [envelope, setEnvelope] = useState(null)
  const [duration, setDuration] = useState(0)
  const [words, setWords] = useState([])
  const [lineGroups, setLineGroups] = useState(null)
  const [lyricsText, setLyricsText] = useState('')
  const [phase, setPhase] = useState('idle')
  const [errorMessage, setErrorMessage] = useState('')
  const [dragging, setDragging] = useState(false)
  const [ai, setAi] = useState({ status: 'idle', progress: 0, message: '' })
  const [transcribeLang, setTranscribeLang] = useState('en')
  const [fontId, setFontId] = useState('outfit')
  const [textCase, setTextCase] = useState('default')
  const [bouncerTab, setBouncerTab] = useState('ball')
  const [bouncerEmoji, setBouncerEmoji] = useState('😀')
  const [themeId, setThemeId] = useState(() => {
    try { return localStorage.getItem(THEME_KEY) || 'default' } catch { return 'default' }
  })
  const [themeColors, setThemeColors] = useState(() => {
    const base = Object.fromEntries(THEMES.map((t) => [t.id, t.colors]))
    try {
      const raw = JSON.parse(localStorage.getItem(THEME_COLORS_KEY) || '{}')
      for (const t of THEMES) if (!t.locked && Array.isArray(raw[t.id]) && raw[t.id].length === 3) base[t.id] = raw[t.id]
    } catch { /* ignore */ }
    return base
  })

  const inputRef = useRef(null)
  const lrcRef = useRef(null)
  const stageRef = useRef(null)
  const urlRef = useRef('')
  const restoreRef = useRef(false)
  const hydratedRef = useRef(false)

  const { lines, wordToLine } = useMemo(() => buildLines(words, { lineGroups }), [words, lineGroups])
  const activeTheme = THEMES.find((t) => t.id === themeId) || THEMES[0]
  const activeColors = themeColors[activeTheme.id] || activeTheme.colors
  const bouncer = useMemo(() => (bouncerTab === 'emoji' ? { type: 'emoji', char: bouncerEmoji } : { type: 'ball', char: '⚽' }), [bouncerTab, bouncerEmoji])
  const activeFont = FONT_OPTIONS.find((f) => f.id === fontId) || FONT_OPTIONS[0]
  const textStyle = useMemo(() => ({ fontFamily: activeFont.family, textCase }), [activeFont, textCase])

  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    }
  }, [])

  useEffect(() => {
    const [c1, c2, c3] = activeColors
    const root = document.documentElement.style
    root.setProperty('--pink', c1)
    root.setProperty('--purple', c2)
    root.setProperty('--cyan', c3)
    root.setProperty('--gradient', `linear-gradient(100deg, ${c1} 0%, ${c2} 48%, ${c3} 100%)`)
    root.setProperty('--gradient-soft', `linear-gradient(135deg, ${hexToRgba(c1, 0.9)}, ${hexToRgba(c2, 0.9)} 50%, ${hexToRgba(c3, 0.9)})`)
    root.setProperty('--accent-bg', hexToRgba(c2, 0.12))
    root.setProperty('--glow-1', hexToRgba(c1, 0.16))
    root.setProperty('--glow-2', hexToRgba(c3, 0.12))
    root.setProperty('--glow-3', hexToRgba(c2, 0.16))
    root.setProperty('--glow-1-strong', hexToRgba(c1, 0.28))
    root.setProperty('--glow-2-strong', hexToRgba(c3, 0.22))
    try {
      localStorage.setItem(THEME_KEY, activeTheme.id)
      localStorage.setItem(THEME_COLORS_KEY, JSON.stringify(themeColors))
    } catch { /* ignore */ }
  }, [activeTheme.id, activeColors, themeColors])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const saved = await loadSession()
      if (cancelled || !saved?.audioBlob) return
      restoreRef.current = true
      setPhase('preparing')
      try {
        const buffer = await decodeAudioFile(saved.audioBlob)
        if (cancelled) return
        const builtEnvelope = buildEnvelope(buffer)
        if (urlRef.current) URL.revokeObjectURL(urlRef.current)
        const url = URL.createObjectURL(saved.audioBlob)
        urlRef.current = url
        setAudioFile({ name: saved.audioName || 'restored-audio', type: saved.audioBlob.type || '', size: saved.audioBlob.size || 0 })
        setAudioUrl(url)
        setAudioBuffer(buffer)
        setEnvelope(builtEnvelope)
        setDuration(buffer.duration)
        setLyricsText(typeof saved.lyricsText === 'string' ? saved.lyricsText : '')
        setWords(Array.isArray(saved.words) ? saved.words : [])
        setLineGroups(Array.isArray(saved.lineGroups) ? saved.lineGroups : null)
        setPhase('ready')
        hydratedRef.current = true
      } catch (error) {
        console.error(error)
        if (cancelled) return
        setErrorMessage('We could not restore your last session.')
        setPhase('error')
      } finally {
        restoreRef.current = false
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!hydratedRef.current || restoreRef.current || !audioFile) return
    void saveSession({ lyricsText, words, lineGroups })
  }, [audioFile, lyricsText, words, lineGroups])

  const loadFile = useCallback(async (file) => {
    if (!isAudioFile(file)) {
      setErrorMessage('That file does not look like audio. Try an MP3, WAV, M4A, OGG or FLAC file.')
      setPhase('error')
      return
    }

    setPhase('preparing')
    setErrorMessage('')
    setWords([])
    setLineGroups(null)
    setLyricsText('')
    setAi({ status: 'idle', progress: 0, message: '' })

    try {
      const buffer = await decodeAudioFile(file)
      const builtEnvelope = buildEnvelope(buffer)

      if (urlRef.current) URL.revokeObjectURL(urlRef.current)
      const url = URL.createObjectURL(file)
      urlRef.current = url

      setAudioFile(file)
      setAudioUrl(url)
      setAudioBuffer(buffer)
      setEnvelope(builtEnvelope)
      setDuration(buffer.duration)
      setPhase('ready')
      hydratedRef.current = true
      void saveSession({
        audioBlob: file,
        audioName: file.name || 'audio',
        audioType: file.type || '',
        lyricsText: '',
        words: [],
        lineGroups: null,
      })
    } catch (error) {
      console.error(error)
      setErrorMessage('We could not decode that audio file. Try a different format or a shorter clip.')
      setPhase('error')
    }
  }, [])

  const openPicker = () => inputRef.current?.click()

  const handleInputChange = (event) => {
    const file = event.target.files?.[0]
    if (file) loadFile(file)
    event.target.value = ''
  }

  const handleDrop = (event) => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) loadFile(file)
  }

  const handleTranscribe = async () => {
    if (!audioBuffer) return
    if (!isTranscriptionSupported()) {
      setAi({ status: 'error', progress: 0, message: 'This browser cannot run the in-browser AI model.' })
      return
    }

    const lang = TRANSCRIBE_LANGUAGES.find((item) => item.id === transcribeLang) || TRANSCRIBE_LANGUAGES[0]
    setAi({ status: 'loading', progress: 0, message: 'Preparing the audio…' })

    try {
      const whisperAudio = await toWhisperAudio(audioBuffer)
      setAi({ status: 'loading', progress: 0.12, message: `Loading the in-browser model (${lang.label})…` })

      const handleModelProgress = (event) => {
        if (!event) return
        if (event.status === 'progress' && typeof event.progress === 'number') {
          const percent = typeof event.overall === 'number' ? event.overall : event.progress
          setAi({
            status: 'loading',
            progress: Math.min(0.95, Math.max(0.12, percent / 100)),
            message: `Downloading the AI model… ${Math.round(percent)}%`,
          })
        } else if (event.status === 'initiate') {
          setAi((state) => (state.status === 'loading' ? state : { status: 'loading', progress: 0.12, message: 'Loading the model…' }))
        }
      }

      await loadTranscriber(handleModelProgress, lang.model)
      setAi({ status: 'running', progress: 1, message: `Listening for the lyrics (${lang.label})…` })
      await new Promise((resolve) => setTimeout(resolve, 60))

      const output = await transcribeAudio(whisperAudio, { onProgress: handleModelProgress, language: transcribeLang, model: lang.model })

      let builtWords = []
      if (output?.chunks?.length) {
        builtWords = wordsFromChunks(output.chunks, duration)
      }
      if (!builtWords.length && output?.text) {
        builtWords = wordsFromText(cleanTranscript(output.text), duration)
      }

      if (!builtWords.length) {
        setAi({
          status: 'error',
          progress: 0,
          message: 'The model could not find words in this track. Paste the lyrics below and we will time them for you.',
        })
        return
      }

      const transcriptLines = buildLines(builtWords)
      setWords(builtWords)
      setLineGroups(null)
      const nextText = transcriptLines.lines.map((line) => line.text).join('\n')
      setLyricsText(nextText)
      void saveSession({ lyricsText: nextText, words: builtWords, lineGroups: null })
      setAi({
        status: 'done',
        progress: 1,
        message: `Found ${builtWords.length} word${builtWords.length === 1 ? '' : 's'}. Edit anything below, then re-time if needed.`,
      })
    } catch (error) {
      console.error(error)
      setAi({
        status: 'error',
        progress: 0,
        message:
          error?.message?.includes('fetch') || error?.message?.includes('network')
            ? 'Could not download the AI model. Check your connection, or paste the lyrics yourself.'
            : 'Transcription failed. Paste the lyrics below and we will time them for you.',
      })
    }
  }

  const handleApplyLyrics = () => {
    if (!duration) return
    const text = lyricsText.trim()
    if (!text) {
      setWords([])
      setLineGroups(null)
      void saveSession({ lyricsText: '', words: [], lineGroups: null })
      return
    }
    const built = retimeWords(words, text, duration)
    setWords(built)
    setLineGroups(null)
    setAi((state) => (state.status === 'error' ? { status: 'idle', progress: 0, message: '' } : state))
    void saveSession({ lyricsText, words: built, lineGroups: null })
  }

  const handleLyricsChange = (event) => {
    const nextText = event.target.value
    setLyricsText(nextText)
    if (!duration) return
    const nextWords = syncWordsToText(nextText, words, duration)
    const nextGroups = lineGroupsFromText(nextText, nextWords)
    setWords(nextWords)
    setLineGroups(nextGroups)
    setAi((state) => (state.status === 'error' ? { status: 'idle', progress: 0, message: '' } : state))
    void saveSession({ lyricsText: nextText, words: nextWords, lineGroups: nextGroups })
  }

  const handleClearLyrics = () => {
    setLyricsText('')
    setWords([])
    setLineGroups(null)
    setAi({ status: 'idle', progress: 0, message: '' })
    void saveSession({ lyricsText: '', words: [], lineGroups: null })
  }

  const handleLrcChange = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    try {
      const raw = await file.text()
      const parsed = parseLrc(raw, duration)

      if (!parsed.text) {
        setAi({ status: 'error', progress: 0, message: 'That .lrc file did not contain any lyric lines.' })
        return
      }

      setLyricsText(parsed.text)
      setWords(parsed.words)
      setLineGroups(parsed.lineGroups || null)
      void saveSession({ lyricsText: parsed.text, words: parsed.words, lineGroups: parsed.lineGroups || null })

      if (parsed.words.length) {
        setAi({
          status: 'done',
          progress: 1,
          message: `Imported ${parsed.words.length} timed words from ${file.name}. Pick a line below to play it and tap-sync.`,
        })
      } else {
        setAi({
          status: 'error',
          progress: 0,
          message: `Imported the words from ${file.name}, but it had no timestamped lines. Apply the lyrics to auto-time them, or use tap sync.`,
        })
      }
    } catch (error) {
      console.error(error)
      setAi({ status: 'error', progress: 0, message: 'We could not read that .lrc file. Save it as UTF-8 text and try again.' })
    }
  }

  const handleTimingCommit = useCallback((nextWords) => {
    setWords(nextWords)
    setAi((state) => (state.status === 'error' ? { status: 'idle', progress: 0, message: '' } : state))
    void saveSession({ words: nextWords })
  }, [])

  const setThemeColor = (index, value) => {
    if (activeTheme.locked) return
    setThemeColors((prev) => {
      const next = [...(prev[activeTheme.id] || activeTheme.colors)]
      next[index] = value
      return { ...prev, [activeTheme.id]: next }
    })
  }

  const resetSong = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = ''
    setAudioFile(null)
    setAudioUrl('')
    setAudioBuffer(null)
    setEnvelope(null)
    setDuration(0)
    setWords([])
    setLineGroups(null)
    setLyricsText('')
    setAi({ status: 'idle', progress: 0, message: '' })
    setErrorMessage('')
    setPhase('idle')
    void clearSession()
  }

  const aiBusy = ai.status === 'loading' || ai.status === 'running'
  const wordCount = lyricsText.trim() ? lyricsText.trim().split(/\s+/).length : 0

  return (
    <div className="app">
      <div className="aurora" aria-hidden="true" />
      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.oga,.opus,.flac,.webm"
        className="file-input"
        onChange={handleInputChange}
      />
      <input
        ref={lrcRef}
        type="file"
        accept=".lrc,.txt,text/plain"
        className="lrc-input"
        onChange={handleLrcChange}
      />

      <header className="site-header">
        <a className="brand" href="#top" onClick={(event) => event.preventDefault()}>
          <span className="brand-ball" aria-hidden="true">
            <span className="brand-trail" />
          </span>
          <span className="brand-text">
            Sing Along <em>With Me</em>
          </span>
        </a>
        <div className="header-right">
          <div className="theme-picker" aria-label="Color theme">
            <div className="theme-swatches">
              {THEMES.map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  className={`theme-swatch ${themeId === theme.id ? 'is-active' : ''}`}
                  style={{ background: `linear-gradient(135deg, ${(themeColors[theme.id] || theme.colors).join(', ')})` }}
                  onClick={() => setThemeId(theme.id)}
                  aria-label={`${theme.name} theme`}
                  aria-pressed={themeId === theme.id}
                  title={theme.name}
                />
              ))}
            </div>
            {!activeTheme.locked && (
              <div className="theme-customize">
                <span className="theme-customize-label">Custom</span>
                {activeColors.map((color, index) => (
                  <label key={index} className="color-chip" style={{ background: color }} title={`Color ${index + 1}`}>
                    <input type="color" value={color} onChange={(event) => setThemeColor(index, event.target.value)} aria-label={`Theme color ${index + 1}`} />
                  </label>
                ))}
              </div>
            )}
          </div>
          <div className="header-note">
            <span className="pulse-dot" />
            Free · runs in your browser
          </div>
        </div>
      </header>

      <main id="top" className="shell">
        {!audioBuffer ? (
          <>
            <section className="hero">
              <p className="eyebrow">Karaoke, but make it yours</p>
              <h1>
                Turn any song into a
                <span className="gradient-text"> bouncing-ball sing-along</span>
              </h1>
              <p className="hero-sub">
                Drop in an audio file, let a free in-browser AI model write the lyrics, and watch a bouncing
                ball lead the rhythm. Prefer full control? Import an .lrc file or tap each word yourself, then
                download the MP4.
              </p>

              <div
                className={`dropzone ${dragging ? 'is-dragging' : ''} ${phase === 'preparing' ? 'is-busy' : ''}`}
                onDragOver={(event) => {
                  event.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={(event) => {
                  event.preventDefault()
                  setDragging(false)
                }}
                onDrop={handleDrop}
                onClick={() => phase !== 'preparing' && openPicker()}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    openPicker()
                  }
                }}
              >
                {phase === 'preparing' ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    <strong>Decoding your audio…</strong>
                    <span className="dropzone-note">Building the rhythm map. Almost there.</span>
                  </>
                ) : (
                  <>
                    <span className="dropzone-icon" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <path
                          d="M12 16V5m0 0 4 4m-4-4L8 9"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path d="M5 15v3h14v-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                      </svg>
                    </span>
                    <strong>Drop your song here</strong>
                    <span className="dropzone-note">MP3, WAV, M4A, OGG, FLAC · or click to browse</span>
                    <span className="dropzone-cta">Choose audio</span>
                  </>
                )}
              </div>

              {phase === 'error' && errorMessage && (
                <div className="inline-error">
                  {errorMessage}
                  <button type="button" className="link-button" onClick={() => setPhase('idle')}>
                    Dismiss
                  </button>
                </div>
              )}

              <p className="privacy-note">
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M12 3l7 3v6c0 4.2-2.9 7.7-7 9-4.1-1.3-7-4.8-7-9V6z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                  <path d="M9.2 12.2l2 2 3.6-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Your audio never leaves this device. Even the transcription runs locally.
              </p>
            </section>

            <section className="steps">
              <article className="step-card">
                <span className="step-index">01</span>
                <h3>Upload</h3>
                <p>Pick any song or voice memo. We decode it right in your browser.</p>
              </article>
              <article className="step-card">
                <span className="step-index">02</span>
                <h3>Transcribe</h3>
                <p>A free Whisper model finds the words and their timing. Prefer your own? Paste them or import an .lrc file.</p>
              </article>
              <article className="step-card">
                <span className="step-index">03</span>
                <h3>Sing &amp; share</h3>
                <p>Follow the bouncing ball, then export a polished MP4 for the group chat.</p>
              </article>
            </section>
          </>
        ) : (
          <section className="studio">
            {phase === 'error' && errorMessage && (
              <div className="inline-error">
                {errorMessage}
                <button type="button" className="link-button" onClick={() => setPhase('ready')}>
                  Dismiss
                </button>
              </div>
            )}
            <div className="studio-head">
              <div className="studio-title">
                <p className="eyebrow">Now singing</p>
                <h1>{audioFile?.name || 'Untitled track'}</h1>
                <p className="studio-sub">
                  {formatDuration(duration)} · {words.length ? `${lines.length} lyric lines` : 'waiting for lyrics'}
                </p>
              </div>
              <div className="studio-actions">
                <button type="button" className="ghost-button" onClick={openPicker}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M12 16V5m0 0 4 4m-4-4L8 9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M5 15v3h14v-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                  Replace audio
                </button>
                <button type="button" className="ghost-button subtle" onClick={resetSong}>
                  Start over
                </button>
              </div>
            </div>

            <Stage
              ref={stageRef}
              key={audioUrl}
              audioUrl={audioUrl}
              audioBuffer={audioBuffer}
              envelope={envelope}
              duration={duration}
              words={words}
              lines={lines}
              wordToLine={wordToLine}
              fileName={audioFile?.name}
              bouncer={bouncer}
              textStyle={textStyle}
            />

            <div className="options-grid">
              <section className="panel bouncer-panel">
                <div className="panel-head">
                  <div>
                    <h2>Bouncing element</h2>
                    <p className="panel-sub">Pick what bounces over the lyrics.</p>
                  </div>
                </div>
                <div className="bouncer-tabs" role="tablist" aria-label="Bouncing element type">
                  <button type="button" role="tab" aria-selected={bouncerTab === 'ball'} className={`bouncer-tab ${bouncerTab === 'ball' ? 'is-active' : ''}`} onClick={() => setBouncerTab('ball')}>
                    <span className="bouncer-tab-icon" aria-hidden="true">⚽</span>
                    Ball
                  </button>
                  <button type="button" role="tab" aria-selected={bouncerTab === 'emoji'} className={`bouncer-tab ${bouncerTab === 'emoji' ? 'is-active' : ''}`} onClick={() => setBouncerTab('emoji')}>
                    <span className="bouncer-tab-icon" aria-hidden="true">😀</span>
                    Emoji
                  </button>
                </div>
                {bouncerTab === 'emoji' && (
                  <div className="emoji-grid" aria-label="Choose emoji">
                    {BOUNCER_EMOJIS.map((item) => (
                      <button
                        key={item.char + item.label}
                        type="button"
                        className={`emoji-choice ${bouncerEmoji === item.char ? 'is-active' : ''}`}
                        onClick={() => setBouncerEmoji(item.char)}
                        aria-label={item.label}
                        aria-pressed={bouncerEmoji === item.char}
                        title={item.label}
                      >
                        {item.char}
                      </button>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel appearance-panel">
                <div className="panel-head">
                  <div>
                    <h2>Appearance</h2>
                    <p className="panel-sub">Font and letter style for the on-screen lyrics.</p>
                  </div>
                </div>
                <div className="appearance-row">
                  <label className="appearance-field">
                    <span className="appearance-label">Font</span>
                    <select className="appearance-select" value={fontId} onChange={(e) => setFontId(e.target.value)}>
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.id} value={f.id}>{f.label}</option>
                      ))}
                    </select>
                  </label>
                  <div className="appearance-field">
                    <span className="appearance-label">Style</span>
                    <div className="case-options" role="group" aria-label="Text case">
                      {CASE_OPTIONS.map((opt) => (
                        <button key={opt.id} type="button" className={`case-option ${textCase === opt.id ? 'is-active' : ''}`} aria-pressed={textCase === opt.id} onClick={() => setTextCase(opt.id)} title={opt.label}>
                          <span className="case-sample">{opt.sample}</span>
                          <span className="case-name">{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <p className="appearance-preview" style={{ fontFamily: activeFont.family }}>
                  {textCase === 'upper' ? 'SING ALONG WITH ME' : textCase === 'lower' ? 'sing along with me' : textCase === 'title' ? 'Sing Along With Me' : 'Sing along with me'}
                </p>
              </section>
            </div>

            <div className="studio-grid">
              <section className="panel lyrics-panel">
                <div className="panel-head">
                  <div>
                    <h2>Lyrics &amp; timing</h2>
                    <p className="panel-sub">
                      Edit the transcript, paste your own words, import an .lrc file, or tap-sync every word.
                    </p>
                  </div>
                  <span className="word-count">{wordCount ? `${wordCount} word${wordCount === 1 ? '' : 's'}` : 'empty'}</span>
                </div>

                <textarea
                  className="lyrics-input"
                  value={lyricsText}
                  onChange={handleLyricsChange}
                  placeholder="Paste the lyrics here, one line per phrase…&#10;&#10;Or hit “Transcribe with AI” and edit what comes back."
                  spellCheck="true"
                />
                <p className="add-line-hint">Type directly here — new lines are auto-timed after the previous line ends.</p>

                <div className="lyrics-actions">
                  <label className="lang-select-wrap">
                    <span className="lang-select-label">Language</span>
                    <select className="lang-select" value={transcribeLang} onChange={(e) => setTranscribeLang(e.target.value)} disabled={aiBusy}>
                      {TRANSCRIBE_LANGUAGES.map((lang) => (
                        <option key={lang.id} value={lang.id}>{lang.label}</option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="primary-button" onClick={handleTranscribe} disabled={aiBusy || !audioBuffer}>
                    {aiBusy ? (
                      <>
                        <span className="spinner small" aria-hidden="true" />
                        Working…
                      </>
                    ) : (
                      <>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            d="M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8M8.4 15.6l-2.8 2.8"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                          />
                        </svg>
                        {words.length ? 'Re-transcribe with AI' : 'Transcribe with AI'}
                      </>
                    )}
                  </button>
                  <button type="button" className="secondary-button" onClick={handleApplyLyrics} disabled={!lyricsText.trim()}>
                    Apply lyrics &amp; re-time
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => lrcRef.current?.click()}
                    disabled={!audioBuffer}
                  >
                    Upload .lrc
                  </button>
                  <button type="button" className="link-button muted" onClick={handleClearLyrics}>
                    Clear
                  </button>
                </div>
                <p className="lang-note">English uses the small English-only model. Other languages/auto-detect use the multilingual Whisper tiny model (downloads once, runs in your browser).</p>

                {ai.status !== 'idle' && (
                  <div className={`ai-status ${ai.status}`}>
                    {aiBusy && <span className="spinner small" aria-hidden="true" />}
                    <span>{ai.message}</span>
                    {aiBusy && ai.status === 'loading' && (
                      <div className="mini-progress">
                        <div style={{ width: `${Math.round(ai.progress * 100)}%` }} />
                      </div>
                    )}
                  </div>
                )}

                <TimingPanel
                  words={words}
                  lines={lines}
                  duration={duration}
                  stageRef={stageRef}
                  onCommit={handleTimingCommit}
                />

                <p className="lyrics-hint">
                  Songs are tricky for speech models. If the words come back wrong, fix them here — matching the
                  number of words keeps the original timing. For real accuracy, import an .lrc file or tap-sync each
                  word yourself.
                </p>
              </section>

              <aside className="side-column">
                <section className="panel">
                  <h2>How the ball works</h2>
                  <ul className="tip-list">
                    <li>The ball taps down on every word as it is sung.</li>
                    <li>The glow and equalizer pulse with the actual audio.</li>
                    <li>Timing comes from the transcript, an imported .lrc file, or your own taps.</li>
                  </ul>
                </section>
                <section className="panel">
                  <h2>Export tips</h2>
                  <ul className="tip-list">
                    <li>MP4 export works best in desktop Chrome or Edge.</li>
                    <li>Videos render offline, so you can keep the tab in the background.</li>
                    <li>The download includes the original audio track.</li>
                  </ul>
                </section>
                <CoffeePanel />
              </aside>
            </div>
          </section>
        )}
      </main>

      <footer className="site-footer">
        <span>Made for kitchen karaoke and road trips.</span>
        <span>Built with Web Audio, WebCodecs &amp; a tiny Whisper model.</span>
      </footer>

    </div>
  )
}

export default App
