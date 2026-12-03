import { useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatRupees, parseRupeesToPaise, todayText } from '../../money'
import { useRequestCode } from '../../useRequestCode'

const EMPTY = { amount: '', method: 'cash', date: '', reference: '', notes: '' }

// A small form that records money received or paid. "target" says what it is for, for example
// { kind: 'invoice_payment', invoiceId } or { kind: 'supplier_payment', supplierId }. "maxPaise"
// (optional) is shown as a hint and checked here as well as by the shop computer.
export default function PaymentForm({ title, submitLabel, target, maxPaise, maxLabel, onDone, onCancel }) {
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const code = useRequestCode()

  const update = (field) => (event) => {
    code.renew()
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  async function save(event) {
    event.preventDefault()
    setError('')
    const paise = parseRupeesToPaise(form.amount)
    if (paise === null || paise < 1) return setError('Enter the amount in rupees, more than zero, with at most 2 decimals.')
    if (maxPaise !== undefined && paise > maxPaise) return setError(`The amount cannot be more than Rs. ${formatRupees(maxPaise)} (${maxLabel}).`)
    setBusy(true)
    try {
      const result = await apiRequest('/api/payments', {
        method: 'POST',
        body: {
          idempotencyKey: code.current(),
          ...target,
          method: form.method,
          amountPaise: paise,
          paidOn: form.date || undefined,
          reference: form.reference.trim() || undefined,
          notes: form.notes.trim() || undefined,
        },
      })
      code.renew()
      setForm(EMPTY)
      onDone(result.payment)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>{title}</h2>
      <div className="fields-row fields-row-4">
        <Field label="Amount (Rs.)" id="payment-amount" value={form.amount} onChange={update('amount')} inputMode="decimal" autoComplete="off" hint={maxPaise !== undefined ? `Up to Rs. ${formatRupees(maxPaise)} (${maxLabel}).` : undefined} />
        <div className="field">
          <label htmlFor="payment-form-method">Paid by</label>
          <select id="payment-form-method" value={form.method} onChange={update('method')}>
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank_transfer">Bank transfer</option>
            <option value="other">Other</option>
          </select>
        </div>
        <Field label="Date (optional)" id="payment-date" type="date" value={form.date} max={todayText()} onChange={update('date')} hint="Leave empty for today." />
        <Field label="Reference (optional)" id="payment-form-reference" value={form.reference} onChange={update('reference')} autoComplete="off" />
      </div>
      <Field label="Notes (optional)" id="payment-notes" value={form.notes} onChange={update('notes')} autoComplete="off" />
      <Notice kind="error">{error}</Notice>
      <div className="row-actions">
        <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : submitLabel}</button>
        {onCancel && <button type="button" className="link-button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  )
}
