import { useEffect, useRef, useState } from 'react'
import Notice from '../components/Notice'
import { apiRequest } from '../api/client'
import { useVoiceInput } from '../useVoiceInput'

const EXAMPLES = [
  "What is today's gold rate?",
  'How much 22K gold stock do we have?',
  'How much did we sell today?',
  'What is our profit this month?',
  'Set 22K gold rate to 7250',
]

const TOOL_NAMES = {
  get_rates: 'Rates', get_stock_summary: 'Stock', find_items: 'Items', get_pool_stock: 'Metal pools', get_sales_summary: 'Sales',
  get_outstanding: 'Money owed', get_orders_summary: 'Orders', get_old_gold: 'Old gold', get_profit: 'Profit and loss',
  propose_set_rate: 'Rate suggestion', prepare_invoice_draft: 'Invoice draft', prepare_order_draft: 'Order draft',
}

// The conversation is kept by the main menu (so it is still here when you come back from another
// page). "chat" is { messages, setMessages }. "onOpenDraft" opens a prepared invoice or order.
export default function AssistantPage({ chat, onOpenDraft }) {
  const { messages, setMessages } = chat
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState(null)
  const bottom = useRef(null)
  const voice = useVoiceInput((heard) => setText((old) => (old ? `${old} ${heard}` : heard)))

  useEffect(() => {
    let stillShown = true
    apiRequest('/api/chat/status').then((answer) => { if (stillShown) setStatus(answer) }).catch(() => {})
    return () => { stillShown = false }
  }, [])

  useEffect(() => { if (bottom.current && bottom.current.scrollIntoView) bottom.current.scrollIntoView({ block: 'end' }) }, [messages, busy])

  const patch = (index, changes) => setMessages((old) => old.map((message, at) => (at === index ? { ...message, ...changes } : message)))

  async function send(question) {
    const clean = question.trim()
    if (!clean || busy) return
    const history = messages.filter((message) => !message.error).slice(-6).map((message) => ({ role: message.role, text: message.text }))
    setMessages((old) => [...old, { role: 'user', text: clean }])
    setText('')
    setBusy(true)
    try {
      const answer = await apiRequest('/api/chat/message', { method: 'POST', body: { message: clean, history }, timeoutMs: 180000 })
      setMessages((old) => [...old, { role: 'assistant', text: answer.reply, toolsUsed: answer.toolsUsed, proposal: answer.proposal, draft: answer.draft }])
    } catch (problem) {
      setMessages((old) => [...old, { role: 'assistant', text: problem.message, error: true }])
    } finally {
      setBusy(false)
    }
  }

  async function confirm(index, proposal) {
    patch(index, { confirming: true, confirmError: '' })
    try {
      const result = await apiRequest('/api/chat/confirm', { method: 'POST', body: { proposalId: proposal.id } })
      patch(index, { confirming: false, confirmed: result.replayed ? 'Already saved earlier.' : 'Saved.' })
    } catch (problem) {
      patch(index, { confirming: false, confirmError: problem.message })
    }
  }

  const unavailable = status && (!status.running || !status.modelReady)

  return (
    <>
      <h1>Assistant</h1>
      <p className="muted">Ask about rates, stock, sales, orders and profit, in plain English. The assistant runs on this computer. It can prepare a new rate, invoice or order, but nothing is saved until you check it and press the button.</p>
      {unavailable && (
        <Notice kind="error">
          {status.running
            ? `The AI model "${status.model}" is not installed yet. In PowerShell run: ollama pull ${status.model}`
            : 'The AI assistant is not running on this computer. Open Ollama from the Start menu, then try again.'}
        </Notice>
      )}
      <section className="card chat">
        <div className="chat-log" aria-live="polite">
          {messages.length === 0 && (
            <div>
              <p className="muted">Try one of these:</p>
              <div className="chat-examples">
                {EXAMPLES.map((example) => (
                  <button key={example} type="button" className="chip" onClick={() => send(example)} disabled={busy}>{example}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map((message, index) => (
            <div key={index} className={`chat-message chat-${message.role}${message.error ? ' chat-error' : ''}`}>
              <p>{message.text}</p>
              {message.toolsUsed && message.toolsUsed.length > 0 && (
                <p className="hint">Based on: {message.toolsUsed.map((name) => TOOL_NAMES[name] || name).join(', ')}</p>
              )}
              {message.toolsUsed && message.toolsUsed.length === 0 && !message.error && (
                <p className="hint">No shop records were looked at for this answer.</p>
              )}
              {message.proposal && (
                <div className="chat-card">
                  <strong>{message.proposal.summary}</strong>
                  {message.confirmed ? <Notice kind="success">{message.confirmed}</Notice> : (
                    <div className="row-actions">
                      <button type="button" className="button" disabled={message.confirming} onClick={() => confirm(index, message.proposal)}>{message.confirming ? 'Saving...' : 'Confirm'}</button>
                      <button type="button" className="link-button" disabled={message.confirming} onClick={() => patch(index, { proposal: null })}>Cancel</button>
                    </div>
                  )}
                  <Notice kind="error">{message.confirmError}</Notice>
                </div>
              )}
              {message.draft && (
                <div className="chat-card">
                  <strong>{message.draft.kind === 'invoice' ? 'Draft invoice ready' : 'Draft order ready'}</strong>
                  <p className="hint">
                    {message.draft.customer ? `Customer: ${message.draft.customer.name}` : 'No customer chosen yet.'}
                    {message.draft.kind === 'invoice' && ` ${message.draft.lines.length} piece(s) added.`}
                    {' '}You review it and save it on the next screen.
                  </p>
                  <div className="row-actions">
                    <button type="button" className="button" onClick={() => onOpenDraft(message.draft)}>{message.draft.kind === 'invoice' ? 'Open the invoice screen' : 'Open the new order screen'}</button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {busy && <p className="muted chat-wait">Thinking... a small AI on this computer can take 10 to 30 seconds.</p>}
          <div ref={bottom} />
        </div>
        <form className="chat-form" onSubmit={(event) => { event.preventDefault(); send(text) }}>
          <label htmlFor="chat-input" className="sr-only">Your question</label>
          <input id="chat-input" value={text} onChange={(event) => setText(event.target.value)} placeholder="Ask a question..." autoComplete="off" maxLength={1000} />
          {voice.supported && (
            <button type="button" className={voice.listening ? 'button secondary listening' : 'button secondary'} onClick={voice.listening ? voice.stop : voice.start} aria-label={voice.listening ? 'Stop listening' : 'Speak your question'}>
              {voice.listening ? 'Listening...' : 'Speak'}
            </button>
          )}
          <button type="submit" className="button" disabled={busy || !text.trim()}>Send</button>
        </form>
        <Notice kind="error">{voice.problem}</Notice>
        {voice.supported && <p className="hint">Speaking uses your browser's own speech recognition (Chrome or Edge), which may send the audio to the browser company. Your shop records never leave this computer.</p>}
      </section>
    </>
  )
}
