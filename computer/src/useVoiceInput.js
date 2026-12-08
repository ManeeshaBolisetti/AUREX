import { useCallback, useEffect, useRef, useState } from 'react'

// Speech-to-text with the recognition built into Chrome and Edge. Where the browser has none,
// "supported" is false and the page simply hides the microphone. English (India) is used.
// "onText" receives the words that were heard.
export function useVoiceInput(onText) {
  const SpeechRecognition = typeof window === 'undefined' ? undefined : window.SpeechRecognition || window.webkitSpeechRecognition
  const [listening, setListening] = useState(false)
  const [problem, setProblem] = useState('')
  const recognition = useRef(null)
  const latest = useRef(onText)
  useEffect(() => { latest.current = onText }, [onText])

  const stop = useCallback(() => { if (recognition.current) recognition.current.stop() }, [])

  const start = useCallback(() => {
    if (!SpeechRecognition) return
    setProblem('')
    const next = new SpeechRecognition()
    next.lang = 'en-IN'
    next.interimResults = false
    next.maxAlternatives = 1
    next.onresult = (event) => {
      const heard = Array.from(event.results).map((result) => result[0].transcript).join(' ').trim()
      if (heard) latest.current(heard)
    }
    next.onerror = (event) => {
      setProblem(event.error === 'not-allowed' ? 'The microphone is blocked. Allow it in the browser address bar.' : 'Could not hear that. Try again.')
    }
    next.onend = () => { setListening(false); recognition.current = null }
    recognition.current = next
    setListening(true)
    next.start()
  }, [SpeechRecognition])

  useEffect(() => () => { if (recognition.current) recognition.current.abort() }, [])

  return { supported: Boolean(SpeechRecognition), listening, problem, start, stop }
}
