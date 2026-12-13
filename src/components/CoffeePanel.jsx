import { useCallback, useEffect, useRef, useState } from 'react'

const MPESA_NUMBER = '+254741146031'

const MPESA_STEPS = [
  'Open M-Pesa on your phone and choose Send Money.',
  'Enter the number below as the recipient.',
  'Type the amount you would like to give and confirm.',
  'Enter your M-Pesa PIN to complete the transfer. Thank you!',
]

const TRANSFER_LINKS = [
  { name: 'Remitly', href: 'https://www.remitly.com/', note: 'Send to M-Pesa, often in minutes' },
  { name: 'Western Union', href: 'https://www.westernunion.com/', note: 'Send to a Kenya mobile wallet' },
  { name: 'WorldRemit', href: 'https://www.worldremit.com/', note: 'International mobile money transfers' },
  { name: 'Wise', href: 'https://wise.com/', note: 'Multi-currency transfers' },
]

function useCopy(timeout = 1800) {
  const [copied, setCopied] = useState(false)
  const timer = useRef(0)

  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(MPESA_NUMBER)
      } else {
        const field = document.createElement('textarea')
        field.value = MPESA_NUMBER
        field.setAttribute('readonly', '')
        field.style.position = 'fixed'
        field.style.opacity = '0'
        document.body.appendChild(field)
        field.select()
        document.execCommand('copy')
        field.remove()
      }
      setCopied(true)
      clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), timeout)
    } catch {
      setCopied(false)
    }
  }, [timeout])

  return { copied, copy }
}

export default function CoffeePanel() {
  const [tab, setTab] = useState('kenya')
  const { copied, copy } = useCopy()

  return (
    <section className="panel coffee-panel" aria-labelledby="coffee-title">
      <div className="coffee-head">
        <span className="coffee-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M5 8h11v5.5A4.5 4.5 0 0 1 11.5 18h-2A4.5 4.5 0 0 1 5 13.5V8Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
            <path d="M16 9.5h1.6a2.4 2.4 0 0 1 0 4.8H16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            <path d="M8 4.5c0 .8.8 1 .8 1.8M11 4.5c0 .8.8 1 .8 1.8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            <path d="M4 21h13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </span>
        <div>
          <h2 id="coffee-title">Coffee for the developer</h2>
          <p className="panel-sub">Enjoying the sing-along? A small tip keeps the ball bouncing.</p>
        </div>
      </div>

      <div className="coffee-tabs" role="tablist" aria-label="Choose where you are sending from">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'kenya'}
          className={`coffee-tab ${tab === 'kenya' ? 'is-active' : ''}`}
          onClick={() => setTab('kenya')}
        >
          In Kenya
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'international'}
          className={`coffee-tab ${tab === 'international' ? 'is-active' : ''}`}
          onClick={() => setTab('international')}
        >
          Outside Kenya
        </button>
      </div>

      <button
        type="button"
        className={`coffee-number ${copied ? 'is-copied' : ''}`}
        onClick={copy}
        aria-label={`Copy M-Pesa number ${MPESA_NUMBER}`}
      >
        <span className="coffee-number-label">M-Pesa number</span>
        <span className="coffee-number-value">{MPESA_NUMBER}</span>
        <span className="copy-badge">{copied ? 'Copied!' : 'Copy'}</span>
      </button>

      {tab === 'kenya' ? (
        <ol className="coffee-steps">
          {MPESA_STEPS.map((step, index) => (
            <li key={step}>
              <span className="coffee-step-index" aria-hidden="true">
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      ) : (
        <div className="coffee-links">
          <p className="panel-sub">These services can send money to the M-Pesa number above — most arrive within minutes.</p>
          <ul className="coffee-link-list">
            {TRANSFER_LINKS.map((item) => (
              <li key={item.name}>
                <a className="coffee-link" href={item.href} target="_blank" rel="noopener noreferrer">
                  <span className="coffee-link-text">
                    <span className="coffee-link-name">{item.name}</span>
                    <span className="coffee-link-note">{item.note}</span>
                  </span>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M14 5h5v5M19 5l-8 8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M18 13.5V18a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V7.5A1.5 1.5 0 0 1 6 6h4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                  </svg>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
