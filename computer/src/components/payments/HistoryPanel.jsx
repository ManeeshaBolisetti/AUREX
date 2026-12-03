import { useEffect, useState } from 'react'
import Notice from '../Notice'
import PaymentTable from './PaymentTable'
import { apiRequest } from '../../api/client'

// Every payment in and out, newest first, with a button to reverse a wrong entry.
export default function HistoryPanel({ onChanged, reloadKey }) {
  const [direction, setDirection] = useState('')
  const [payments, setPayments] = useState(null)
  const [error, setError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)

  useEffect(() => {
    let stillShown = true
    const query = new URLSearchParams({ limit: '200' })
    if (direction) query.set('direction', direction)
    apiRequest(`/api/payments?${query}`)
      .then((answer) => { if (stillShown) { setPayments(answer.payments); setError('') } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [direction, reloadNumber, reloadKey])

  return (
    <section className="card">
      <h2>Payment history</h2>
      <div className="field">
        <label htmlFor="payment-direction">Show</label>
        <select id="payment-direction" value={direction} onChange={(event) => setDirection(event.target.value)}>
          <option value="">Money in and out</option>
          <option value="in">Money received</option>
          <option value="out">Money paid out (refunds and suppliers)</option>
        </select>
      </div>
      <Notice kind="error">{error}</Notice>
      {!payments && !error && <p className="muted">Loading...</p>}
      {payments && <PaymentTable payments={payments} onChanged={() => { setReloadNumber((number) => number + 1); onChanged() }} />}
    </section>
  )
}
