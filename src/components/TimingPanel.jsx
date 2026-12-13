import { useCallback, useEffect, useRef, useState } from 'react'
import { wordsFromStarts } from '../lib/lyrics'

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.00'
  const minutes = Math.floor(seconds / 60)
  const rest = (seconds % 60).toFixed(2).padStart(5, '0')
  return `${minutes}:${rest}`
}

export default function TimingPanel({ words, lines = [], duration, stageRef, onCommit }) {
  const [lineIndex, setLineIndex] = useState(0)
  const [cursor, setCursor] = useState(0)
  const [taps, setTaps] = useState([])
  const [recording, setRecording] = useState(false)
  const [hint, setHint] = useState('')
  const [now, setNow] = useState(0)
  const [tapOffsetMs, setTapOffsetMs] = useState(-80)
  const [syncSpeed, setSyncSpeed] = useState(0.75)

  const tapsRef = useRef([])
  const activeRef = useRef(false)
  const playUntilRef = useRef(null)
  const wordsRef = useRef(words)
  const lineIndexRef = useRef(0)
  const linesRef = useRef(lines)

  const safeLineIndex = lines.length === 0 ? 0 : Math.min(lineIndex, lines.length - 1)
  const line = lines[safeLineIndex] || null
  const lineWords = line ? line.indices.map((index) => words[index]) : []
  const total = lineWords.length

  useEffect(() => {
    wordsRef.current = words
  }, [words])
  useEffect(() => {
    linesRef.current = lines
  }, [lines])
  useEffect(() => {
    lineIndexRef.current = safeLineIndex
  }, [safeLineIndex])

  const currentPlayhead = useCallback(() => {
    const time = stageRef.current?.getTime?.()
    return Number.isFinite(time) ? time : 0
  }, [stageRef])

  useEffect(() => {
    if (!line) return undefined
    const tick = () => {
      const value = currentPlayhead()
      setNow(value)

      const limit = playUntilRef.current
      if (limit !== null && value >= limit) {
        stageRef.current?.pause?.()
        playUntilRef.current = null
      }

      const li = lineIndexRef.current
      const ln = linesRef.current[li]
      const tapsNow = tapsRef.current
      if (!ln || tapsNow.length >= ln.indices.length) return
      if (activeRef.current && value >= ln.end + 0.25) {
        stageRef.current?.pause?.()
        activeRef.current = false
        setRecording(false)
      }
    }
    tick()
    const id = window.setInterval(tick, 80)
    return () => window.clearInterval(id)
  }, [line, stageRef, taps.length, currentPlayhead])

  useEffect(() => {
    if (lineIndex >= lines.length && lines.length > 0) {
      stageRef.current?.pause?.()
      activeRef.current = false
    }
  }, [lineIndex, lines.length, stageRef])

  const openLine = (index) => {
    stageRef.current?.pause?.()
    playUntilRef.current = null
    activeRef.current = false
    setRecording(false)
    setLineIndex(index)
    setCursor(0)
    setTaps([])
    tapsRef.current = []
    setHint('')
    stageRef.current?.setPlaybackRate?.(1)
  }

  const prepareFrom = (startIndex) => {
    const li = lineIndexRef.current
    const ln = linesRef.current[li]
    if (!ln) return []
    const existing = ln.indices.map((wordIndex) => wordsRef.current[wordIndex]?.start ?? 0)
    const kept = existing.slice(0, startIndex)
    setCursor(startIndex)
    setTaps(kept)
    tapsRef.current = kept
    return kept
  }

  const startLine = (startIndex = 0) => {
    if (!line) {
      setHint('Add lyrics first, then choose a line to sync.')
      return
    }
    const kept = prepareFrom(startIndex)
    setHint('')
    playUntilRef.current = null
    const startTime = startIndex === 0 ? Math.max(0, line.start - 0.2) : Math.max(0, (kept[startIndex - 1] ?? line.start) - 0.15)
    stageRef.current?.setPlaybackRate?.(syncSpeed)
    stageRef.current?.seek?.(startTime)
    stageRef.current?.play?.()
    activeRef.current = true
    setRecording(true)
  }

  const playLine = () => {
    if (!line) return
    activeRef.current = false
    setRecording(false)
    playUntilRef.current = line.end + 0.15
    stageRef.current?.setPlaybackRate?.(1)
    stageRef.current?.seek?.(Math.max(0, line.start - 0.1))
    stageRef.current?.play?.()
  }

  const recordTap = useCallback(() => {
    if (!activeRef.current) return
    const li = lineIndexRef.current
    const ln = linesRef.current[li]
    const values = tapsRef.current
    if (!ln || values.length >= ln.indices.length) return

    const raw = Math.max(0, currentPlayhead() + tapOffsetMs / 1000)
    const floor = values.length > 0 ? values[values.length - 1] : 0
    const next = [...values, Math.max(floor, raw)]
    tapsRef.current = next
    setTaps(next)
    setCursor(next.length)

    if (next.length >= ln.indices.length) {
      activeRef.current = false
      setRecording(false)
      stageRef.current?.pause?.()
      stageRef.current?.setPlaybackRate?.(1)
      setHint('All words in this line are tapped. Press Done to save, or retap a word.')
    }
  }, [stageRef, currentPlayhead, tapOffsetMs])

  useEffect(() => {
    if (!recording) return undefined
    const onKeyDown = (event) => {
      if (event.key !== ' ' && event.key !== 'Enter') return
      const tag = event.target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) return
      event.preventDefault()
      recordTap()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [recording, recordTap])

  const undo = () => {
    if (!tapsRef.current.length) return
    const next = tapsRef.current.slice(0, -1)
    tapsRef.current = next
    setTaps(next)
    setCursor(next.length)
    setHint('')
  }

  const nudgeWord = (index, delta) => {
    const li = lineIndexRef.current
    const ln = linesRef.current[li]
    if (!ln || index < 0 || index >= ln.indices.length) return
    const starts = wordsRef.current.map((word) => word.start)
    const wordIndex = ln.indices[index]
    const prev = index > 0 ? starts[ln.indices[index - 1]] : 0
    const next = index + 1 < ln.indices.length ? starts[ln.indices[index + 1]] : (duration || Number.POSITIVE_INFINITY)
    const limit = Number.isFinite(duration) && duration > 0 ? duration : Number.POSITIVE_INFINITY
    const value = Math.max(prev, Math.min(next, Math.min(limit, (starts[wordIndex] || 0) + delta)))
    starts[wordIndex] = value
    onCommit(wordsFromStarts(wordsRef.current, starts, duration))
    if (index < tapsRef.current.length) {
      const nextTaps = [...tapsRef.current]
      nextTaps[index] = value
      for (let i = index + 1; i < nextTaps.length; i += 1) nextTaps[i] = Math.max(nextTaps[i], nextTaps[i - 1])
      for (let i = index - 1; i >= 0; i -= 1) nextTaps[i] = Math.min(nextTaps[i], nextTaps[i + 1])
      tapsRef.current = nextTaps
      setTaps(nextTaps)
    }
  }

  const retapFromWord = (index) => {
    if (!line) return
    setHint(`Retapping from "${lineWords[index]?.text ?? ''}".`)
    startLine(index)
  }

  const saveLine = () => {
    const li = lineIndexRef.current
    const ln = linesRef.current[li]
    const values = tapsRef.current
    if (!ln) return
    if (values.length < ln.indices.length) {
      setHint(`Tap ${ln.indices.length - values.length} more word${ln.indices.length - values.length === 1 ? '' : 's'} before saving.`)
      return
    }

    const starts = wordsRef.current.map((word) => word.start)
    ln.indices.forEach((wordIndex, index) => {
      starts[wordIndex] = values[index]
    })
    onCommit(wordsFromStarts(wordsRef.current, starts, duration))

    stageRef.current?.pause?.()
    stageRef.current?.setPlaybackRate?.(1)
    activeRef.current = false
    setRecording(false)
    setHint(`Saved line ${li + 1}.`)

    if (li + 1 < linesRef.current.length) {
      const nextIndex = li + 1
      setLineIndex(nextIndex)
      setCursor(0)
      setTaps([])
      tapsRef.current = []
    }
  }

  const stampWord = (index) => {
    if (!line) return
    const starts = wordsRef.current.map((word) => word.start)
    starts[line.indices[index]] = Math.max(0, currentPlayhead())
    onCommit(wordsFromStarts(wordsRef.current, starts, duration))
    setHint(`Stamped "${lineWords[index]?.text ?? ''}" at ${formatTime(currentPlayhead())}.`)
  }

  const lineProgress = total ? Math.min(1, taps.length / total) : 0

  return (
    <div className="timing-panel">
      <div className="timing-head">
        <div>
          <h3>Manual timing</h3>
          <p>Pick a line, play it, then tap each word as you hear it. Markers show where you tapped.</p>
        </div>
        {line && (
          <span className="word-count">
            Line {lineIndex + 1}/{lines.length}
          </span>
        )}
      </div>

      {!line ? (
        <p className="timing-empty">Add lyrics above (or import an .lrc file) to unlock line-by-line timing.</p>
      ) : (
        <>
          <div className="line-picker">
            {lines.map((entry, index) => (
              <button
                key={entry.index}
                type="button"
                className={`line-chip ${index === lineIndex ? 'is-active' : ''}`}
                onClick={() => openLine(index)}
              >
                {index + 1}. {entry.text}
              </button>
            ))}
          </div>

          <div className="line-sync-card">
            <div className="line-sync-top">
              <div>
                <p className="line-sync-label">Current line</p>
                <p className="line-sync-text">{line.text}</p>
              </div>
              <div className="line-sync-time">
                <span>{formatTime(line.start)} – {formatTime(line.end)}</span>
                <span className="line-sync-now">now {formatTime(now)}</span>
              </div>
            </div>

            <div className="sync-controls">
              <label className="sync-control">
                <span>Tap offset</span>
                <input
                  type="range"
                  min="-250"
                  max="250"
                  step="10"
                  value={tapOffsetMs}
                  onChange={(event) => setTapOffsetMs(Number(event.target.value))}
                />
                <strong>{tapOffsetMs > 0 ? `+${tapOffsetMs}` : tapOffsetMs} ms</strong>
              </label>
              <label className="sync-control">
                <span>Sync speed</span>
                <select value={syncSpeed} onChange={(event) => setSyncSpeed(Number(event.target.value))}>
                  <option value={0.5}>0.5×</option>
                  <option value={0.75}>0.75×</option>
                  <option value={1}>1×</option>
                </select>
              </label>
            </div>

            <div className="word-tap-list" aria-label="Words in this line">
              {lineWords.map((word, index) => {
                const tapped = index < taps.length
                const current = recording && index === cursor
                return (
                  <button
                    key={`${line.index}-${index}-${word.text}`}
                    type="button"
                    className={`word-tap ${tapped ? 'is-tapped' : ''} ${current ? 'is-current' : ''}`}
                    onClick={() => (tapped ? retapFromWord(index) : current ? recordTap() : null)}
                    title={tapped ? `Retap from "${word.text}"` : current ? 'Tap this word' : word.text}
                  >
                    <span className="word-tap-text">{word.text}</span>
                    <span className="word-tap-dot" aria-hidden="true" />
                    <span className="word-tap-time">{tapped ? formatTime(taps[index]) : 'tap'}</span>
                  </button>
                )
              })}
            </div>

            <div className="tap-progress">
              <div style={{ width: `${Math.round(lineProgress * 100)}%` }} />
            </div>

            <div className="line-sync-status">
              <span>{taps.length}/{total} words tapped</span>
              <span>{recording ? 'Listening… tap on each word' : 'Ready to sync this line'}</span>
            </div>

            <button
              type="button"
              className={`tap-pad line-tap-pad ${recording ? 'is-active' : ''}`}
              onPointerDown={(event) => {
                if (event.pointerType === 'mouse' && event.button !== 0) return
                recordTap()
              }}
              disabled={!recording}
            >
              <span className="tap-pad-label">{recording ? 'Tap' : 'Tap pad'}</span>
              <span className="tap-pad-word">{recording ? lineWords[cursor]?.text || 'Line complete' : 'Start line sync'}</span>
            </button>

            <div className="timing-actions">
              {recording ? (
                <button type="button" className="secondary-button" onClick={() => { activeRef.current = false; setRecording(false); playUntilRef.current = null; stageRef.current?.pause?.(); stageRef.current?.setPlaybackRate?.(1) }}>
                  Pause
                </button>
              ) : (
                <button type="button" className="primary-button" onClick={() => startLine(taps.length === total ? 0 : taps.length)}>
                  {taps.length ? (taps.length === total ? 'Retap line' : 'Resume line') : 'Start line sync'}
                </button>
              )}
              <button type="button" className="secondary-button" onClick={playLine}>
                Play line
              </button>
              <button type="button" className="ghost-button" onClick={undo} disabled={!taps.length}>
                Undo tap
              </button>
              <button type="button" className="ghost-button" onClick={() => retapFromWord(0)} disabled={!total}>
                Restart line
              </button>
              <button type="button" className="ghost-button" onClick={() => nudgeWord(Math.max(0, cursor - 1), -0.05)} disabled={!taps.length}>
                Nudge -50ms
              </button>
              <button type="button" className="ghost-button" onClick={() => nudgeWord(Math.max(0, cursor - 1), 0.05)} disabled={!taps.length}>
                Nudge +50ms
              </button>
              <button type="button" className="primary-button" onClick={saveLine} disabled={taps.length !== total}>
                Done
              </button>
            </div>

            {hint && <p className="timing-note">{hint}</p>}
          </div>

          <details className="timing-details">
            <summary>Fine-tune this line (manual seconds)</summary>
            <div className="word-timeline">
              {lineWords.map((word, index) => (
                <div className={`word-timing-row ${recording && index === cursor ? 'is-next' : ''}`} key={`${line.index}-${index}-${word.text}`}>
                  <button type="button" className="word-jump" onClick={() => stageRef.current?.seek?.(word.start)} title={`Seek to ${formatTime(word.start)}`}>
                    <span className="word-index">{String(index + 1).padStart(2, '0')}</span>
                    <span className="word-text">{word.text}</span>
                  </button>
                  <input
                    key={`${line.index}-${index}-${word.start.toFixed(2)}`}
                    type="number"
                    className="word-time"
                    min="0"
                    max={duration || undefined}
                    step="0.01"
                    defaultValue={word.start.toFixed(2)}
                    onBlur={(event) => {
                      const value = Number(event.target.value)
                      if (!Number.isFinite(value) || value < 0) return
                      const starts = words.map((entry) => entry.start)
                      starts[line.indices[index]] = Math.max(0, Math.min(duration || Number.POSITIVE_INFINITY, value))
                      onCommit(wordsFromStarts(words, starts, duration))
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                    }}
                    aria-label={`Start time for ${word.text}`}
                  />
                  <button type="button" className="word-stamp" onClick={() => stampWord(index)} title="Set this word to the current playhead" aria-label={`Set ${word.text} to current playhead`}>
                    ↦
                  </button>
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </div>
  )
}
