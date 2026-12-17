import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createScene } from '../lib/renderer'
import { canExportMp4, exportMp4 } from '../lib/exporter'
import { CoffeeSupport } from './CoffeePanel'

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const total = Math.floor(seconds)
  const minutes = Math.floor(total / 60)
  const rest = String(total % 60).padStart(2, '0')
  return `${minutes}:${rest}`
}

function baseName(name) {
  if (!name) return 'sing-along'
  return name.replace(/\.[^.]+$/, '') || 'sing-along'
}
export default forwardRef(function Stage({ audioUrl, audioBuffer, envelope, duration, words, lines, wordToLine, fileName, bouncer, textStyle }, ref) {
  const canvasRef = useRef(null)
  const audioRef = useRef(null)
  const sceneRef = useRef(null)
  const rafRef = useRef(0)
  const lastReportRef = useRef(-1)
  const abortRef = useRef(null)

  const [playing, setPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [exportState, setExportState] = useState({ status: 'idle', progress: 0, message: '' })
  const [notice, setNotice] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const [showVisualizer, setShowVisualizer] = useState(true)
  const [showProgress, setShowProgress] = useState(true)
  const previewUrlRef = useRef('')

  const exportSupported = canExportMp4()

  useImperativeHandle(
    ref,
    () => ({
      getTime: () => audioRef.current?.currentTime || 0,
      seek: (time) => {
        const audio = audioRef.current
        if (!audio) return
        const max = duration || audio.duration || 0
        const next = Math.max(0, Math.min(max || 0, Number(time) || 0))
        audio.currentTime = next
        lastReportRef.current = next
        setCurrentTime(next)
      },
      play: () => {
        const audio = audioRef.current
        if (audio) audio.play().catch(() => {})
      },
      pause: () => audioRef.current?.pause(),
      isPlaying: () => Boolean(audioRef.current && !audioRef.current.paused),
      setPlaybackRate: (rate) => {
        const next = Number(rate) || 1
        const audio = audioRef.current
        if (audio) audio.playbackRate = next
        setPlaybackRate(next)
      },
      getPlaybackRate: () => audioRef.current?.playbackRate || 1,
    }),
    [duration],
  )

  useEffect(() => {
    let cancelled = false
    sceneRef.current = null

    const build = async () => {
      try {
        if (document.fonts?.ready) await document.fonts.ready
      } catch {
        // fonts are optional
      }
      if (cancelled) return
      sceneRef.current = createScene({ words, lines, wordToLine, envelope, duration, showVisualizer, showProgress, bouncer, fontFamily: textStyle?.fontFamily, textCase: textStyle?.textCase })
      const canvas = canvasRef.current
      const audio = audioRef.current
      if (canvas) {
        const ctx = canvas.getContext('2d')
        sceneRef.current.draw(ctx, audio ? audio.currentTime : 0, performance.now() / 1000)
      }
    }

    build()
    return () => {
      cancelled = true
    }
  }, [words, lines, wordToLine, envelope, duration, showVisualizer, showProgress, bouncer, textStyle])

  useEffect(() => {
    let last = 0
    const loop = (timestamp) => {
      rafRef.current = requestAnimationFrame(loop)
      if (timestamp - last < 30) return
      last = timestamp

      const scene = sceneRef.current
      const canvas = canvasRef.current
      const audio = audioRef.current
      if (scene && canvas) {
        const ctx = canvas.getContext('2d')
        scene.draw(ctx, audio ? audio.currentTime : 0, timestamp / 1000)
      }
      if (audio) {
        const time = audio.currentTime
        if (Math.abs(time - lastReportRef.current) > 0.09) {
          lastReportRef.current = time
          setCurrentTime(time)
        }
      }
    }
    rafRef.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(rafRef.current)
  }, [])

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort()
    }
  }, [])

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
    }
  }, [])

  useEffect(() => {
    const audio = audioRef.current
    if (audio) {
      audio.playbackRate = playbackRate
      audio.preservesPitch = true
    }
  }, [playbackRate, audioUrl])

  const togglePlay = async () => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) {
      if (audio.ended || (duration > 0 && audio.currentTime >= duration - 0.05)) {
        audio.currentTime = 0
      }
      try {
        await audio.play()
      } catch {
        setNotice('Playback was blocked by the browser. Tap play once more.')
      }
    } else {
      audio.pause()
    }
  }

  const restart = () => {
    const audio = audioRef.current
    if (!audio) return
    audio.currentTime = 0
    lastReportRef.current = 0
    setCurrentTime(0)
  }

  const handleSeek = (event) => {
    const time = Number(event.target.value)
    const audio = audioRef.current
    if (audio) audio.currentTime = time
    lastReportRef.current = time
    setCurrentTime(time)
  }

  const handleExport = async () => {
    if (exportState.status === 'running') return
    if (!words.length) {
      setNotice('Add lyrics first so the bouncing ball has words to follow.')
      return
    }
    const scene = createScene({ words, lines, wordToLine, envelope, duration, showVisualizer, showProgress, bouncer, fontFamily: textStyle?.fontFamily, textCase: textStyle?.textCase })
    if (!scene) {
      setNotice('The stage is still warming up. Try again in a moment.')
      return
    }
    if (!exportSupported) {
      setNotice('MP4 export needs WebCodecs. Please use a recent Chrome or Edge on desktop.')
      return
    }

    audioRef.current?.pause()
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = ''
    }
    setPreviewUrl('')
    const controller = new AbortController()
    abortRef.current = controller
    setExportState({ status: 'running', progress: 0, message: 'Preparing…' })

    try {
      const blob = await exportMp4({
        audioBuffer,
        scene,
        duration,
        filename: `${baseName(fileName)}-sing-along.mp4`,
        signal: controller.signal,
        onProgress: (progress, message) => {
          setExportState({ status: 'running', progress, message })
        },
      })
      if (blob) {
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current)
        const url = URL.createObjectURL(blob)
        previewUrlRef.current = url
        setPreviewUrl(url)
      }
      setExportState({ status: 'done', progress: 1, message: 'Saved to your downloads.' })
    } catch (error) {
      if (error?.name === 'AbortError') {
        setExportState({ status: 'idle', progress: 0, message: '' })
      } else {
        setExportState({
          status: 'error',
          progress: 0,
          message: error?.message || 'Something went wrong while exporting.',
        })
      }
    } finally {
      abortRef.current = null
    }
  }

  const sliderMax = Math.max(duration || 0, 0.1)
  const sliderValue = Math.min(currentTime, sliderMax)

  return (
    <div className="stage">
      <div className="stage-frame">
        <canvas ref={canvasRef} width={1280} height={720} className="stage-canvas" />
        {!words.length && (
          <div className="stage-badge">
            <span className="dot" />
            Waiting for lyrics
          </div>
        )}
      </div>

      <audio
        ref={audioRef}
        src={audioUrl}
        preload="auto"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setCurrentTime(duration)
        }}
      />

      <div className="player">
        <button type="button" className="play-button" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>
          {playing ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <rect x="6" y="5" width="4" height="14" rx="1.4" fill="currentColor" />
              <rect x="14" y="5" width="4" height="14" rx="1.4" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M8 5.5v13l11-6.5z" fill="currentColor" />
            </svg>
          )}
        </button>

        <button type="button" className="icon-button" onClick={restart} aria-label="Restart">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M12 5a7 7 0 1 0 6.7 9"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path d="M12 2v6H6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        <span className="time">{formatTime(currentTime)}</span>
        <input
          type="range"
          className="seek"
          min="0"
          max={sliderMax}
          step="0.01"
          value={sliderValue}
          onChange={handleSeek}
          aria-label="Seek"
          style={{ '--fill': `${(sliderValue / sliderMax) * 100}%` }}
        />
        <span className="time">{formatTime(duration)}</span>

        <button
          type="button"
          className="export-button"
          onClick={handleExport}
          disabled={exportState.status === 'running' || !words.length}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M12 4v10m0 0 4-4m-4 4-4-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M5 17v2h14v-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          Download MP4
        </button>
      </div>

      <div className="stage-meta">
        <span>{words.length ? `${words.length} timed words · ${lines.length} lines` : 'No lyrics yet'}</span>
        <div className="stage-toggles">
          <label className="stage-toggle">
            <input type="checkbox" checked={showVisualizer} onChange={(e) => setShowVisualizer(e.target.checked)} />
            <span>Visualizer</span>
          </label>
          <label className="stage-toggle">
            <input type="checkbox" checked={showProgress} onChange={(e) => setShowProgress(e.target.checked)} />
            <span>Progress bar</span>
          </label>
        </div>
        <span>{exportSupported ? 'MP4 export ready' : 'MP4 export unavailable in this browser'}</span>
      </div>

      {notice && (
        <button type="button" className="notice" onClick={() => setNotice('')}>
          {notice}
        </button>
      )}

      {exportState.status === 'running' && (
        <div className="export-overlay" role="dialog" aria-modal="true" aria-label="Exporting video">
          <div className="export-card">
            <h3>Building your sing-along…</h3>
            <p>{exportState.message}</p>
            <div className="export-progress">
              <div style={{ width: `${Math.round(exportState.progress * 100)}%` }} />
            </div>
            <div className="export-row">
              <span>{Math.round(exportState.progress * 100)}%</span>
              <button type="button" className="ghost-button" onClick={() => abortRef.current?.abort()}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {exportState.status === 'error' && (
        <button
          type="button"
          className="export-toast error"
          onClick={() => setExportState({ status: 'idle', progress: 0, message: '' })}
        >
          {exportState.message}
        </button>
      )}

      {exportState.status === 'done' && (
        <div className="export-overlay" role="dialog" aria-modal="true" aria-label="Your sing-along is ready">
          <div className="export-card export-done">
            <div className="export-done-head">
              <span className="export-check" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M5 13l4 4L19 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <div>
                <h3>Your sing-along is ready</h3>
                <p>{exportState.message || 'Saved to your downloads.'}</p>
              </div>
            </div>

            {previewUrl && (
              <video className="export-preview" src={previewUrl} controls playsInline preload="metadata" />
            )}

            <CoffeeSupport />

            <div className="export-done-actions">
              <button
                type="button"
                className="ghost-button"
                onClick={() => setExportState({ status: 'idle', progress: 0, message: '' })}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
})
