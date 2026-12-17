import { sampleEnvelope } from './audio'

const W = 1280
const H = 720
const DEFAULT_FONT = "'Outfit', 'Segoe UI', system-ui, -apple-system, sans-serif"

function applyCase(text, mode) {
  if (mode === 'upper') return String(text).toUpperCase()
  if (mode === 'lower') return String(text).toLowerCase()
  if (mode === 'title') return String(text).replace(/\p{L}[\p{L}\p{N}'’]*/gu, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
  return String(text)
}

function readTheme() {
  const s = getComputedStyle(document.documentElement)
  const pick = (name, fallback) => s.getPropertyValue(name).trim() || fallback
  return {
    pink: pick('--pink', '#ff5fa2'),
    cyan: pick('--cyan', '#43e8ff'),
    purple: pick('--purple', '#a855f7'),
    word: 'rgba(214,208,255,',
  }
}

function hexToRgb(hex) {
  const value = (hex || '').replace('#', '').trim()
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value
  const num = Number.parseInt(full, 16)
  if (!Number.isFinite(num) || full.length !== 6) return { r: 255, g: 95, b: 162 }
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 }
}

function rgba(hex, a) {
  const { r, g, b } = hexToRgb(hex)
  return `rgba(${r},${g},${b},${a})`
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function smoothstep(value) {
  const x = clamp(value, 0, 1)
  return x * x * (3 - 2 * x)
}

function hash(value) {
  const x = Math.sin(value * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, height / 2, width / 2)
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

export function createScene({ words, lines, wordToLine, envelope, duration, showVisualizer = true, showProgress = true, bouncer = { type: 'ball', char: '⚽' }, fontFamily = DEFAULT_FONT, textCase = 'default' }) {
  const measure = document.createElement('canvas').getContext('2d')
  const BASE = 68
  const AVAILABLE = W - 150
  const displayText = (index) => applyCase(words[index].text, textCase)

  const lineLayouts = lines.map((line) => {
    measure.font = `800 ${BASE}px ${fontFamily}`
    const widths = line.indices.map((index) => measure.measureText(displayText(index)).width / BASE)
    const gapUnit = 0.32
    const units = widths.reduce((sum, value) => sum + value, 0) + gapUnit * (widths.length - 1)
    const widthAtBase = units * BASE
    const fontSize = widthAtBase > AVAILABLE ? Math.max(30, (BASE * AVAILABLE) / widthAtBase) : BASE
    return { ...line, widths, gapUnit, fontSize }
  })

  function positionsFor(layout, fontSize) {
    const widths = layout.widths.map((unit) => unit * fontSize)
    const gap = layout.gapUnit * fontSize
    const total = widths.reduce((sum, value) => sum + value, 0) + gap * (widths.length - 1)
    let cursor = (W - total) / 2
    const lefts = []
    const centers = []
    for (let i = 0; i < widths.length; i += 1) {
      lefts.push(cursor)
      centers.push(cursor + widths[i] / 2)
      cursor += widths[i] + gap
    }
    return { widths, gap, total, lefts, centers, fontSize }
  }

  function locate(time) {
    if (!words.length) return { lineIndex: -1, wordInLine: -1, progress: 0, activeWord: -1 }
    let activeWord = -1
    let lo = 0
    let hi = words.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (words[mid].start <= time) {
        activeWord = mid
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }
    if (activeWord < 0) return { lineIndex: 0, wordInLine: -1, progress: 0, activeWord: -1 }
    const lineIndex = wordToLine[activeWord] ?? 0
    const line = lines[lineIndex]
    const wordInLine = line.indices.indexOf(activeWord)
    const word = words[activeWord]
    const progress = clamp((time - word.start) / Math.max(0.06, word.end - word.start), 0, 1)
    return { lineIndex, wordInLine, progress, activeWord }
  }

  function drawBackground(ctx, time, amplitude, C) {
    const gradient = ctx.createLinearGradient(0, 0, W * 0.4, H)
    gradient.addColorStop(0, '#190b36')
    gradient.addColorStop(0.5, '#0c0620')
    gradient.addColorStop(1, '#04020c')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, W, H)

    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    const floatX = W * 0.5 + Math.sin(time * 0.21) * W * 0.22
    const floatY = H * 0.44 + Math.cos(time * 0.29) * H * 0.12
    const purple = ctx.createRadialGradient(floatX, floatY, 0, floatX, floatY, 360 + amplitude * 260)
    purple.addColorStop(0, rgba(C.purple, 0.24 + amplitude * 0.22))
    purple.addColorStop(0.55, rgba(C.purple, 0.08))
    purple.addColorStop(1, rgba(C.purple, 0))
    ctx.fillStyle = purple
    ctx.fillRect(0, 0, W, H)

    const pinkX = W * 0.78 + Math.cos(time * 0.17) * W * 0.14
    const pinkY = H * 0.7 + Math.sin(time * 0.23) * H * 0.1
    const pink = ctx.createRadialGradient(pinkX, pinkY, 0, pinkX, pinkY, 320 + amplitude * 200)
    pink.addColorStop(0, rgba(C.pink, 0.14 + amplitude * 0.16))
    pink.addColorStop(1, rgba(C.pink, 0))
    ctx.fillStyle = pink
    ctx.fillRect(0, 0, W, H)

    const cyanX = W * 0.18 + Math.sin(time * 0.13) * W * 0.1
    const cyanY = H * 0.36 + Math.cos(time * 0.19) * H * 0.08
    const cyan = ctx.createRadialGradient(cyanX, cyanY, 0, cyanX, cyanY, 280 + amplitude * 170)
    cyan.addColorStop(0, rgba(C.cyan, 0.1 + amplitude * 0.12))
    cyan.addColorStop(1, rgba(C.cyan, 0))
    ctx.fillStyle = cyan
    ctx.fillRect(0, 0, W, H)

    ctx.restore()
  }

  function drawParticles(ctx, time, amplitude, C) {
    const count = 48
    for (let i = 0; i < count; i += 1) {
      const seed = hash(i)
      const speed = 10 + (i % 6) * 7
      const span = H + 160
      const y = H + 40 - ((time * speed + seed * span * 2.2) % span)
      const x = seed * W + Math.sin(time * 0.5 + i * 1.7) * 26
      const radius = 1 + (i % 3) * 0.7
      const color = i % 3 === 0 ? C.cyan : i % 3 === 1 ? C.pink : C.purple
      ctx.beginPath()
      ctx.fillStyle = color
      ctx.globalAlpha = 0.06 + amplitude * 0.16
      ctx.arc(x, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  function drawEqualizer(ctx, time, envelopeRef, C) {
    const bars = 60
    const margin = 70
    const usable = W - margin * 2
    const slot = usable / bars
    const barWidth = slot * 0.5
    for (let i = 0; i < bars; i += 1) {
      const amplitude = sampleEnvelope(envelopeRef, time - i * 0.006)
      const wobble = 0.5 + 0.5 * Math.sin(time * 4.2 + i * 0.55)
      const wobble2 = 0.5 + 0.5 * Math.sin(time * 2.1 + i * 0.9 + 1.4)
      const height = (6 + amplitude * 150 * (0.35 + 0.65 * wobble)) * (0.45 + 0.55 * wobble2)
      const x = margin + i * slot + (slot - barWidth) / 2
      const gradient = ctx.createLinearGradient(0, H, 0, H - Math.max(8, height))
      gradient.addColorStop(0, rgba(C.cyan, 0.42))
      gradient.addColorStop(0.5, rgba(C.purple, 0.34))
      gradient.addColorStop(1, rgba(C.pink, 0.5))
      ctx.fillStyle = gradient
      roundRect(ctx, x, H - Math.max(8, height), barWidth, Math.max(8, height), barWidth / 2)
      ctx.fill()
    }
  }

  function drawWordmark(ctx) {
    ctx.save()
    ctx.font = `600 16px ${fontFamily}`
    ctx.fillStyle = 'rgba(255,255,255,0.26)'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    if ('letterSpacing' in ctx) ctx.letterSpacing = '7px'
    ctx.fillText('SING ALONG WITH ME', W / 2, 44)
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'
    ctx.restore()
  }

  function drawProgress(ctx, time, C) {
    const margin = 70
    const width = W - margin * 2
    const y = H - 18
    ctx.fillStyle = 'rgba(255,255,255,0.1)'
    roundRect(ctx, margin, y, width, 5, 2.5)
    ctx.fill()
    const ratio = duration > 0 ? clamp(time / duration, 0, 1) : 0
    if (ratio > 0) {
      const gradient = ctx.createLinearGradient(margin, 0, margin + width, 0)
      gradient.addColorStop(0, C.pink)
      gradient.addColorStop(1, C.cyan)
      ctx.fillStyle = gradient
      roundRect(ctx, margin, y, Math.max(5, width * ratio), 5, 2.5)
      ctx.fill()
    }
  }

  function drawStaticLine(ctx, layout, y, fontSize, opacity) {
    const metrics = positionsFor(layout, fontSize)
    ctx.save()
    ctx.globalAlpha = opacity
    ctx.font = `800 ${fontSize}px ${fontFamily}`
    ctx.fillStyle = '#cfc6ff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    layout.indices.forEach((wordIndex, i) => {
      ctx.fillText(displayText(wordIndex), metrics.centers[i], y)
    })
    ctx.restore()
  }

  function drawCurrentLine(ctx, layout, metrics, y, wordInLine, progress, opacity, C) {
    const { widths, centers, fontSize } = metrics
    ctx.save()
    ctx.globalAlpha = opacity
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `800 ${fontSize}px ${fontFamily}`

    layout.indices.forEach((wordIndex, i) => {
      const text = displayText(wordIndex)
      const width = widths[i]
      const center = centers[i]
      const isActive = i === wordInLine
      const isSung = wordInLine >= 0 && i < wordInLine
      const fill = isSung ? 1 : isActive ? progress : 0

      ctx.save()
      ctx.translate(center, y)
      if (isActive) {
        const scale = 1 + 0.06 * Math.sin(Math.PI * progress)
        ctx.scale(scale, scale)
      }

      ctx.fillStyle = `${C.word}0.32)`
      ctx.fillText(text, 0, 0)

      if (fill > 0.002) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(-width / 2 - 3, -fontSize, (width + 6) * fill, fontSize * 2)
        ctx.clip()
        if (isActive) {
          const gradient = ctx.createLinearGradient(-width / 2, 0, width / 2, 0)
          gradient.addColorStop(0, C.pink)
          gradient.addColorStop(0.55, C.pink)
          gradient.addColorStop(1, C.cyan)
          ctx.fillStyle = gradient
          ctx.shadowColor = rgba(C.pink, 0.85)
          ctx.shadowBlur = 26
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.95)'
          ctx.shadowColor = 'rgba(255,255,255,0.35)'
          ctx.shadowBlur = 12
        }
        ctx.fillText(text, 0, 0)
        ctx.restore()
      }
      ctx.restore()
    })

    if (wordInLine >= 0 && wordInLine < widths.length) {
      const center = centers[wordInLine]
      const width = Math.max(20, widths[wordInLine] * 0.92)
      const underlineY = y + fontSize * 0.62
      const gradient = ctx.createLinearGradient(center - width / 2, 0, center + width / 2, 0)
      gradient.addColorStop(0, C.pink)
      gradient.addColorStop(1, C.cyan)
      ctx.globalAlpha = opacity * 0.8
      ctx.fillStyle = gradient
      roundRect(ctx, center - width / 2, underlineY, width, 6, 3)
      ctx.fill()
      ctx.globalAlpha = opacity
    }

    ctx.restore()
  }

  function drawBall(ctx, metrics, y, wordInLine, progress, time, C, isLastWord = false) {
    const { centers, fontSize } = metrics
    const radius = Math.max(13, fontSize * 0.31)
    const wordTop = y - fontSize * 0.5
    const restY = wordTop - radius - 12
    const hopHeight = fontSize * 0.95

    let x = centers[0] ?? W / 2
    let ballY
    let squash
    let hop = 0

    if (wordInLine < 0) {
      ballY = restY - Math.abs(Math.sin(time * 2.1)) * fontSize * 0.4
      squash = Math.max(0, 1 - Math.abs(Math.sin(time * 2.1)) * 4)
    } else {
      const target = centers[wordInLine]
      const previous = wordInLine > 0 ? centers[wordInLine - 1] : target
      const travel = smoothstep(clamp(progress / 0.42, 0, 1))
      x = previous + (target - previous) * travel
      hop = isLastWord ? 0 : Math.sin(Math.PI * clamp(progress, 0, 1))
      ballY = restY - hop * hopHeight
      squash = clamp(1 - hop, 0, 1)
    }

    const radiusX = radius * (1 + squash * 0.16)
    const radiusY = radius * (1 - squash * 0.15)

    ctx.save()
    ctx.fillStyle = 'rgba(5,2,12,0.45)'
    const shadowWidth = radius * (1.5 - hop * 0.5)
    ctx.beginPath()
    ctx.ellipse(x, wordTop + radius + 6, shadowWidth, radius * 0.3, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    if (wordInLine >= 0 && progress < 0.5) {
      const ringProgress = progress / 0.5
      ctx.save()
      ctx.globalAlpha = (1 - ringProgress) * 0.5
      ctx.strokeStyle = C.pink
      ctx.lineWidth = 2.5
      ctx.beginPath()
      ctx.arc(x, ballY, radius * (1.1 + ringProgress * 2.4), 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    if (bouncer && bouncer.type === 'emoji' && bouncer.char) {
      ctx.save()
      ctx.translate(x, ballY)
      ctx.scale(radiusX / radius, radiusY / radius)
      ctx.font = `${Math.round(radius * 2.1)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.shadowColor = rgba(C.pink, 0.55)
      ctx.shadowBlur = radius * 1.4
      ctx.fillText(bouncer.char, 0, radius * 0.06)
      ctx.restore()
      return
    }

    ctx.save()
    ctx.shadowColor = 'rgba(255,95,162,0.75)'
    ctx.shadowBlur = radius * 2.4
    const gradient = ctx.createRadialGradient(
      x - radius * 0.35,
      ballY - radius * 0.4,
      radius * 0.15,
      x,
      ballY,
      radius * 1.15,
    )
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.24, '#ffeef7')
    gradient.addColorStop(0.55, C.pink)
    gradient.addColorStop(1, C.purple)
    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.ellipse(x, ballY, radiusX, radiusY, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    ctx.save()
    ctx.fillStyle = 'rgba(255,255,255,0.85)'
    ctx.beginPath()
    ctx.arc(x - radius * 0.32, ballY - radius * 0.36, radius * 0.22, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  function drawPrompt(ctx, time, C) {
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `800 40px ${fontFamily}`
    ctx.fillStyle = 'rgba(255,255,255,0.9)'
    ctx.fillText(applyCase('Add lyrics to begin the sing-along', textCase), W / 2, H * 0.52)
    ctx.font = `500 22px ${fontFamily}`
    ctx.fillStyle = 'rgba(206,198,255,0.6)'
    ctx.fillText(applyCase('Transcribe your audio, or paste the lyrics yourself.', textCase), W / 2, H * 0.6)

    const bob = Math.abs(Math.sin(time * 2.2)) * 46
    const radius = 20
    const y = H * 0.36 - bob
    if (bouncer && bouncer.type === 'emoji' && bouncer.char) {
      ctx.font = `${Math.round(radius * 2.2)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`
      ctx.shadowColor = rgba(C.pink, 0.6)
      ctx.shadowBlur = 28
      ctx.fillText(bouncer.char, W / 2, y)
    } else {
      ctx.shadowColor = 'rgba(255,95,162,0.75)'
      ctx.shadowBlur = 40
      const gradient = ctx.createRadialGradient(W / 2 - 7, y - 8, 4, W / 2, y, radius * 1.1)
      gradient.addColorStop(0, '#ffffff')
      gradient.addColorStop(0.5, C.pink)
      gradient.addColorStop(1, C.purple)
      ctx.fillStyle = gradient
      ctx.beginPath()
      ctx.arc(W / 2, y, radius, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  function draw(ctx, time, wall) {
    const amplitude = sampleEnvelope(envelope, time)
    const C = readTheme()
    ctx.save()
    ctx.clearRect(0, 0, W, H)
    drawBackground(ctx, time, amplitude, C)
    drawParticles(ctx, time, amplitude, C)
    if (showVisualizer) drawEqualizer(ctx, time, envelope, C)

    const vignette = ctx.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, W * 0.78)
    vignette.addColorStop(0, 'rgba(0,0,0,0)')
    vignette.addColorStop(1, 'rgba(0,0,0,0.5)')
    ctx.fillStyle = vignette
    ctx.fillRect(0, 0, W, H)

    if (!lines.length || !words.length) {
      drawPrompt(ctx, wall, C)
    } else {
      const state = locate(time)

      if (state.lineIndex >= 0) {
        const currentLayout = lineLayouts[state.lineIndex]
        const appear = state.lineIndex === 0 ? 1 : smoothstep((time - currentLayout.start) / 0.36)
        const lineY = H * 0.47 + (1 - appear) * 22
        const metrics = positionsFor(currentLayout, currentLayout.fontSize)
        const opacity = 0.25 + 0.75 * appear
        const isLastWord = state.wordInLine >= 0 && state.wordInLine === currentLayout.indices.length - 1
        drawCurrentLine(ctx, currentLayout, metrics, lineY, state.wordInLine, state.progress, opacity, C)
        drawBall(ctx, metrics, lineY, state.wordInLine, state.progress, wall, C, isLastWord)
      }

      const nextIndex = state.lineIndex + 1
      if (nextIndex > 0 && nextIndex < lineLayouts.length) {
        const nextLayout = lineLayouts[nextIndex]
        drawStaticLine(ctx, nextLayout, H * 0.645, nextLayout.fontSize * 0.5, 0.3)
      }
    }

    drawWordmark(ctx)
    if (showProgress) drawProgress(ctx, time, C)
    ctx.restore()
  }

  return { draw, width: W, height: H }
}
