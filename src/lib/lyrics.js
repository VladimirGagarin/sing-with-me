const TINY_WORD = /^[\p{P}\p{S}]+$/u

function wordWeight(token) {
  const letters = token.replace(/[^\p{L}\p{N}']/gu, '')
  return Math.max(1, letters.length || (TINY_WORD.test(token) ? 0.4 : 1))
}

export function cleanTranscript(text) {
  return (text || '')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/♪/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeWords(words, duration) {
  const cleaned = []
  for (const word of words) {
    if (!word || !word.text) continue
    const text = word.text.trim()
    if (!text) continue
    let start = Number(word.start)
    let end = Number(word.end)
    if (!Number.isFinite(start)) start = 0
    if (!Number.isFinite(end)) end = start + 0.3
    start = Math.max(0, Math.min(duration, start))
    end = Math.min(duration, Math.max(start + 0.08, end))
    cleaned.push({ text, start, end, weight: wordWeight(text) })
  }

  cleaned.sort((a, b) => a.start - b.start)

  let previousEnd = 0
  for (const word of cleaned) {
    if (word.start < previousEnd) word.start = previousEnd
    if (word.end <= word.start + 0.05) word.end = word.start + 0.28
    word.end = Math.min(duration, Math.max(word.start + 0.08, word.end))
    previousEnd = word.end
  }

  return cleaned
}

export function wordsFromChunks(chunks, duration) {
  const words = []
  let previousEnd = 0

  for (const chunk of chunks || []) {
    const text = cleanTranscript(chunk?.text)
    if (!text) continue
    const tokens = text.split(' ').filter(Boolean)
    if (!tokens.length) continue

    const rawStart = chunk?.timestamp?.[0]
    const rawEnd = chunk?.timestamp?.[1]
    let start = typeof rawStart === 'number' && Number.isFinite(rawStart) ? rawStart : previousEnd
    start = Math.max(0, Math.min(duration, start))

    let end = typeof rawEnd === 'number' && Number.isFinite(rawEnd) ? rawEnd : null
    if (end === null || end <= start) {
      const estimate = tokens.reduce((sum, token) => sum + wordWeight(token), 0) * 0.28
      end = start + Math.max(0.35, estimate)
    }
    end = Math.min(duration, Math.max(start + 0.1, end))

    const span = end - start
    const weights = tokens.map(wordWeight)
    const total = weights.reduce((sum, value) => sum + value, 0)
    let cursor = start

    tokens.forEach((token, index) => {
      const weight = span * (weights[index] / total)
      const tokenStart = cursor
      const tokenEnd = index === tokens.length - 1 ? end : cursor + weight
      words.push({ text: token, start: tokenStart, end: tokenEnd })
      cursor = tokenEnd
    })

    previousEnd = end
  }

  return normalizeWords(words, duration)
}

export function wordsFromText(text, duration) {
  const tokens = (text || '').split(/\s+/).filter(Boolean)
  if (!tokens.length || duration <= 0) return []

  const weights = tokens.map(wordWeight)
  const total = weights.reduce((sum, value) => sum + value, 0)
  const padding = Math.min(1.6, duration * 0.015)
  const usable = Math.max(0.5, duration - padding * 2)
  let cursor = padding

  const words = tokens.map((token, index) => {
    const span = usable * (weights[index] / total)
    const start = cursor
    cursor += span
    return { text: token, start, end: start + span }
  })

  return normalizeWords(words, duration)
}

export function retimeWords(previousWords, text, duration) {
  const tokens = (text || '').split(/\s+/).filter(Boolean)
  if (!tokens.length) return []
  if (previousWords.length === tokens.length && previousWords.length > 0) {
    return previousWords.map((word, index) => ({ ...word, text: tokens[index] }))
  }
  return wordsFromText(tokens.join(' '), duration)
}

const LRC_META = /^\[(ar|ti|al|by|offset|length|re|ve|tool|encoding):(.*)\]$/i
const LRC_LINE = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g
const LRC_WORD = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g

function lrcSeconds(minutes, seconds, fraction) {
  const whole = (Number(minutes) || 0) * 60 + (Number(seconds) || 0)
  if (!fraction) return whole
  const part = Number(`0.${String(fraction).padEnd(3, '0').slice(0, 3)}`)
  return whole + (Number.isFinite(part) ? part : 0)
}

function stripLrcMarks(text) {
  return (text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/♪/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function wordsFromSegments(segments, lineEnd) {
  const words = []

  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i]
    const tokens = (segment.text || '').split(/\s+/).filter(Boolean)
    if (!tokens.length) continue

    const start = Math.max(0, segment.time)
    let end = i + 1 < segments.length ? segments[i + 1].time : lineEnd
    if (!(end > start)) end = start + Math.max(0.18, tokens.length * 0.22)

    const span = end - start
    const weights = tokens.map(wordWeight)
    const total = weights.reduce((sum, value) => sum + value, 0) || 1
    let cursor = start

    tokens.forEach((token, index) => {
      const width = span * (weights[index] / total)
      const tokenStart = cursor
      const tokenEnd = index === tokens.length - 1 ? end : cursor + width
      words.push({ text: token, start: tokenStart, end: tokenEnd })
      cursor = tokenEnd
    })
  }

  return words
}

function enhancedLrcSegments(body, lineStart, offset) {
  const segments = []
  LRC_WORD.lastIndex = 0
  let match
  let lastIndex = 0
  let pendingTime = null

  while ((match = LRC_WORD.exec(body))) {
    const chunk = stripLrcMarks(body.slice(lastIndex, match.index))
    if (chunk) {
      const time = pendingTime === null ? lineStart : pendingTime
      segments.push({ time: Math.max(0, time), text: chunk })
    }
    pendingTime = lrcSeconds(match[1], match[2], match[3]) + offset
    lastIndex = match.index + match[0].length
  }

  if (pendingTime !== null) {
    const tail = stripLrcMarks(body.slice(lastIndex))
    if (tail) segments.push({ time: Math.max(0, pendingTime), text: tail })
  }

  return segments
}

export function parseLrc(raw, duration) {
  const source = String(raw || '').replace(/\r\n?/g, '\n')
  let offset = 0
  const entries = []

  for (const rawLine of source.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue

    const meta = line.match(LRC_META)
    if (meta) {
      if (meta[1].toLowerCase() === 'offset') {
        const value = Number(meta[2].trim())
        if (Number.isFinite(value)) offset = value / 1000
      }
      continue
    }

    LRC_LINE.lastIndex = 0
    const stamps = []
    let match
    while ((match = LRC_LINE.exec(line))) {
      stamps.push(lrcSeconds(match[1], match[2], match[3]))
    }
    if (!stamps.length) continue

    const body = line.replace(LRC_LINE, '').trim()
    for (const stamp of stamps) {
      entries.push({ time: Math.max(0, stamp + offset), body })
    }
  }

  if (!entries.length) {
    return { text: source.trim(), words: [], lineGroups: null }
  }

  entries.sort((a, b) => a.time - b.time)

  const limit = Number.isFinite(duration) && duration > 0 ? duration : Infinity
  const textLines = []
  const words = []
  const lineGroups = []

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    const clean = stripLrcMarks(entry.body)
    if (!clean) continue
    textLines.push(clean)

    const next = i + 1 < entries.length ? entries[i + 1].time : null
    const estimate = clean.split(/\s+/).reduce((sum, token) => sum + wordWeight(token), 0) * 0.32
    const lineEnd = Math.min(
      limit,
      Math.max(entry.time + 0.2, next !== null ? next : entry.time + Math.max(0.6, estimate)),
    )

    const segments = enhancedLrcSegments(entry.body, entry.time, offset)
    const lineSegments = segments.length ? segments : [{ time: entry.time, text: clean }]
    const lineWords = normalizeWords(wordsFromSegments(lineSegments, lineEnd), limit)
    const startIndex = words.length
    words.push(...lineWords)
    if (lineWords.length) lineGroups.push({ start: startIndex, count: lineWords.length })
  }

  return { text: textLines.join('\n'), words, lineGroups: lineGroups.length ? lineGroups : null }
}

export function wordsFromStarts(words, starts, duration) {
  const limit = Number.isFinite(duration) && duration > 0 ? duration : Infinity
  const timed = []
  let previous = 0

  for (let i = 0; i < words.length; i += 1) {
    let start = Number(starts[i])
    if (!Number.isFinite(start)) start = previous
    start = Math.max(previous, Math.min(limit, start))
    timed.push({ text: words[i].text, start })
    previous = start
  }

  for (let i = 0; i < timed.length; i += 1) {
    const current = timed[i]
    const next = i + 1 < timed.length ? timed[i + 1].start : null
    if (next !== null) {
      current.end = Math.max(current.start + 0.05, next)
    } else {
      current.end = Math.max(current.start + 0.05, Math.min(limit, current.start + 0.3))
    }
    current.weight = wordWeight(current.text)
  }

  return timed
}

export function buildLines(words, options = {}) {
  if (options.lineGroups?.length) {
    const lines = []
    const wordToLine = new Array(words.length).fill(0)
    let lineIndex = 0

    for (const group of options.lineGroups) {
      const indices = []
      for (let i = 0; i < group.count; i += 1) {
        const wordIndex = group.start + i
        if (wordIndex >= 0 && wordIndex < words.length) indices.push(wordIndex)
      }
      if (!indices.length) continue
      for (const wordIndex of indices) wordToLine[wordIndex] = lineIndex
      lines.push({
        index: lineIndex,
        indices,
        start: words[indices[0]].start,
        end: words[indices[indices.length - 1]].end,
        text: indices.map((i) => words[i].text).join(' '),
      })
      lineIndex += 1
    }

    if (lines.length) return { lines, wordToLine }
  }

  const { maxWords = 6, maxChars = 30, gapBreak = 0.55 } = options
  const rawLines = []
  let current = []
  let chars = 0

  const flush = () => {
    if (current.length) {
      rawLines.push(current)
      current = []
      chars = 0
    }
  }

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i]
    const previous = i > 0 ? words[i - 1] : null
    const gap = previous ? word.start - previous.end : 0
    const length = word.text.length

    if (
      current.length &&
      (current.length >= maxWords ||
        chars + 1 + length > maxChars ||
        gap > gapBreak ||
        /[.!?;:]$/.test(previous.text))
    ) {
      flush()
    }

    current.push(i)
    chars += (current.length > 1 ? 1 : 0) + length
  }
  flush()

  const lines = rawLines.map((indices, index) => ({
    index,
    indices,
    start: words[indices[0]].start,
    end: words[indices[indices.length - 1]].end,
    text: indices.map((i) => words[i].text).join(' '),
  }))

  const wordToLine = new Array(words.length).fill(0)
  for (const line of lines) {
    for (const wordIndex of line.indices) wordToLine[wordIndex] = line.index
  }

  return { lines, wordToLine }
}
