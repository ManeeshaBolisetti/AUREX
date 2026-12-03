import { useEffect, useRef, useState } from 'react'
import Field from '../components/Field'
import Notice from '../components/Notice'
import { apiRequest } from '../api/client'
import { formatDate, formatRupees, parseRupeesToPaise, todayText } from '../money'

const keyOf = (item) => `${item.metalCode}|${item.purity}`
const labelOf = (item) => `${item.metalName || item.metalCode} ${item.purity}`

// A new code for one press of "Save rate". Sending the same code again (a retry) never saves a
// second rate.
const newRequestCode = () => crypto.randomUUID()

export default function RatesPage() {
  const [purities, setPurities] = useState([])
  const [latest, setLatest] = useState(null)
  const [history, setHistory] = useState([])
  const [filter, setFilter] = useState('')
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)

  const [form, setForm] = useState({ choice: 'GOLD|22K', rate: '', date: todayText(), notes: '' })
  const [formError, setFormError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const requestCode = useRef(newRequestCode())

  useEffect(() => {
    let stillShown = true
    const [metalCode, purity] = filter ? filter.split('|') : []
    const query = metalCode ? `?metalCode=${encodeURIComponent(metalCode)}&purity=${encodeURIComponent(purity)}&limit=200` : '?limit=200'
    Promise.all([apiRequest('/api/rates/purities'), apiRequest('/api/rates/latest'), apiRequest(`/api/rates/history${query}`)])
      .then(([purityAnswer, latestAnswer, historyAnswer]) => {
        if (!stillShown) return
        setPurities(purityAnswer.purities)
        setLatest(latestAnswer.rates)
        setHistory(historyAnswer.rates)
        setLoadError('')
      })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [filter, reloadNumber])

  const today = todayText()
  const latestByKey = new Map((latest || []).map((rate) => [keyOf(rate), rate]))
  const currentIds = new Set((latest || []).map((rate) => rate.id))
  const choices = purities.length ? purities : [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }]

  // Any change to the form means it is a different request, so it gets a new code.
  const update = (field) => (event) => {
    requestCode.current = newRequestCode()
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  async function saveRate(event) {
    event.preventDefault()
    setFormError('')
    setMessage('')
    const paise = parseRupeesToPaise(form.rate)
    if (paise === null || paise < 1) {
      setFormError('Enter the rate in rupees per gram, with at most 2 decimals, for example 7250.50.')
      return
    }
    const [metalCode, purity] = form.choice.split('|')
    setBusy(true)
    try {
      const result = await apiRequest('/api/rates', {
        method: 'POST',
        body: {
          idempotencyKey: requestCode.current,
          metalCode,
          purity,
          ratePerGramPaise: paise,
          effectiveDate: form.date || today,
          notes: form.notes.trim() || undefined,
        },
      })
      const saved = result.rate
      setMessage(`Saved: ${labelOf(saved)} = Rs. ${formatRupees(saved.ratePerGramPaise)} per gram, dated ${formatDate(saved.effectiveDate)}.`)
      requestCode.current = newRequestCode()
      setForm((old) => ({ ...old, rate: '', notes: '' }))
      setReloadNumber((number) => number + 1)
    } catch (problem) {
      setFormError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h1>Rates</h1>
      <p className="muted">
        The rate per gram for each metal and purity. If today&apos;s rate is not entered, the last rate stays in use and its date is shown.
        Old rates are never changed: to fix a mistake, enter the correct rate again.
      </p>

      <Notice kind="error">{loadError}</Notice>

      <section className="card">
        <h2>Current rates</h2>
        {!latest && !loadError && <p className="muted">Loading...</p>}
        {latest && (
          <table>
            <thead>
              <tr><th>Metal and purity</th><th className="number-cell">Rate per gram</th><th>Dated</th><th>Status</th><th>Entered by</th></tr>
            </thead>
            <tbody>
              {choices.map((item) => {
                const rate = latestByKey.get(keyOf(item))
                if (!rate) {
                  return (
                    <tr key={keyOf(item)}>
                      <td>{labelOf(item)}</td>
                      <td className="number-cell">-</td>
                      <td>-</td>
                      <td><span className="badge badge-failed">No rate yet</span></td>
                      <td>-</td>
                    </tr>
                  )
                }
                const isToday = rate.effectiveDate === today
                return (
                  <tr key={keyOf(item)}>
                    <td>{labelOf(rate)}</td>
                    <td className="number-cell">Rs. {formatRupees(rate.ratePerGramPaise)}</td>
                    <td>{formatDate(rate.effectiveDate)}</td>
                    <td>
                      <span className={`badge ${isToday ? 'badge-connected' : 'badge-checking'}`}>
                        {isToday ? "Today's rate" : "Today's rate not entered"}
                      </span>
                    </td>
                    <td>{rate.enteredBy || '-'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </section>

      <form className="card" onSubmit={saveRate}>
        <h2>Enter a new rate</h2>
        <div className="fields-row fields-row-4">
          <div className="field">
            <label htmlFor="rate-choice">Metal and purity</label>
            <select id="rate-choice" value={form.choice} onChange={update('choice')}>
              {choices.map((item) => <option key={keyOf(item)} value={keyOf(item)}>{labelOf(item)}</option>)}
            </select>
          </div>
          <Field label="Rate per gram (Rs.)" id="rate-amount" value={form.rate} onChange={update('rate')} inputMode="decimal" placeholder="7250.50" autoComplete="off" required />
          <Field label="Effective date" id="rate-date" type="date" value={form.date} max={today} onChange={update('date')} required />
          <Field label="Note (optional)" id="rate-notes" value={form.notes} onChange={update('notes')} maxLength={200} autoComplete="off" />
        </div>
        <Notice kind="error">{formError}</Notice>
        <Notice kind="success">{message}</Notice>
        <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Save rate'}</button>
      </form>

      <section className="card">
        <h2>Rate history</h2>
        <div className="field">
          <label htmlFor="history-filter">Show</label>
          <select id="history-filter" value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="">All metals and purities</option>
            {choices.map((item) => <option key={keyOf(item)} value={keyOf(item)}>{labelOf(item)}</option>)}
          </select>
        </div>
        {history.length === 0 && !loadError && <p className="muted">No rates have been entered yet.</p>}
        {history.length > 0 && (
          <table>
            <thead>
              <tr><th>Dated</th><th>Metal and purity</th><th className="number-cell">Rate per gram</th><th>Entered by</th><th>Entered at</th><th>Note</th></tr>
            </thead>
            <tbody>
              {history.map((rate) => (
                <tr key={rate.id}>
                  <td>{formatDate(rate.effectiveDate)}</td>
                  <td>
                    {labelOf(rate)}
                    {currentIds.has(rate.id) && <span className="badge badge-connected">Current</span>}
                  </td>
                  <td className="number-cell">Rs. {formatRupees(rate.ratePerGramPaise)}</td>
                  <td>{rate.enteredBy || '-'}</td>
                  <td>{new Date(rate.enteredAt).toLocaleString()}</td>
                  <td>{rate.notes || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
