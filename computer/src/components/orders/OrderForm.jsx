import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import CustomerPicker from '../billing/CustomerPicker'
import OrderItemForm from './OrderItemForm'
import { MAKING_NAMES } from './describe'
import { apiRequest } from '../../api/client'
import { formatGrams, formatRupees, parseRupeesToPaise, todayText } from '../../money'
import { useRequestCode } from '../../useRequestCode'

// Books a new order: the customer, one or more items (each with a fixed or estimated price), the
// expected delivery date and, if the customer pays one, an advance. Nothing is added to stock.
// "initial" can carry a customer, notes and delivery date prepared by the assistant.
export default function OrderForm({ initial = {}, onSaved, onCancel }) {
  const [customer, setCustomer] = useState(initial.customer || null)
  const [items, setItems] = useState([])
  const [purities, setPurities] = useState([])
  const [delivery, setDelivery] = useState(initial.deliveryDate || '')
  const [notes, setNotes] = useState(initial.notes || '')
  const [advance, setAdvance] = useState({ amount: '', method: 'cash', reference: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const code = useRequestCode()

  useEffect(() => {
    let stillShown = true
    apiRequest('/api/rates/purities').then((data) => { if (stillShown) setPurities(data.purities) }).catch(() => {})
    return () => { stillShown = false }
  }, [])

  const touch = () => code.renew()
  const quoted = items.reduce((sum, item) => sum + (item.amountPaise || 0), 0)

  async function save() {
    setError('')
    if (!customer) return setError('Choose the customer.')
    if (items.length === 0) return setError('Add at least one item.')
    let advancePaise
    if (advance.amount.trim() !== '') {
      advancePaise = parseRupeesToPaise(advance.amount)
      if (advancePaise === null || advancePaise < 1) return setError('Enter the advance in rupees, more than zero, with at most 2 decimals.')
    }
    setBusy(true)
    try {
      const result = await apiRequest('/api/orders', {
        method: 'POST',
        body: {
          idempotencyKey: code.current(),
          customerId: customer.id,
          expectedDeliveryDate: delivery || undefined,
          notes: notes.trim() || undefined,
          items,
          advance: advancePaise ? { amountPaise: advancePaise, method: advance.method, reference: advance.reference.trim() || undefined } : undefined,
        },
      })
      code.renew()
      onSaved(result)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="link-button" onClick={onCancel}>Back</button>
      <h1>New order</h1>
      <section className="card">
        <CustomerPicker value={customer} onChange={(next) => { touch(); setCustomer(next) }} required />
        <div className="fields-row">
          <Field label="Expected delivery date (optional)" id="order-delivery" type="date" value={delivery} min={todayText()} onChange={(event) => { touch(); setDelivery(event.target.value) }} />
          <Field label="Notes (optional)" id="order-notes" value={notes} onChange={(event) => { touch(); setNotes(event.target.value) }} autoComplete="off" />
        </div>
      </section>

      <section className="card">
        <h2>Add an item</h2>
        <OrderItemForm purities={purities} submitLabel="Add item" onSubmit={(item) => { touch(); setItems((old) => [...old, item]) }} />
      </section>

      <section className="card">
        <h2>Items in this order</h2>
        {items.length === 0 ? <p className="muted">No items yet.</p> : (
          <table>
            <thead><tr><th>#</th><th>Item</th><th>Metal</th><th className="number-cell">Expected (g)</th><th>Making charge</th><th>Price</th><th /></tr></thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={`${item.description}-${index}`}>
                  <td>{index + 1}</td>
                  <td>{item.description}</td>
                  <td>{item.metalCode} {item.purity}</td>
                  <td className="number-cell">{formatGrams(item.expectedWeightMg)}</td>
                  <td>{MAKING_NAMES[item.making.method].split(' (')[0]}: {item.making.method === 'percentage' ? `${(item.making.value / 100).toFixed(2)}%` : `Rs. ${formatRupees(item.making.value)}`}</td>
                  <td>{item.priceType === 'fixed' ? 'Fixed' : 'Estimated'}{item.amountPaise ? `: Rs. ${formatRupees(item.amountPaise)}` : ''}</td>
                  <td><button type="button" className="link-button" onClick={() => { touch(); setItems((old) => old.filter((_, at) => at !== index)) }} aria-label={`Remove item ${index + 1}`}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {items.length > 0 && <p><strong>Quoted so far: Rs. {formatRupees(quoted)}</strong> <span className="hint">(estimated prices are not final: the invoice is made from the real weight)</span></p>}
      </section>

      <section className="card">
        <h2>Advance (optional)</h2>
        <div className="fields-row">
          <Field label="Advance received (Rs.)" id="order-advance" value={advance.amount} onChange={(event) => { touch(); setAdvance((old) => ({ ...old, amount: event.target.value })) }} inputMode="decimal" autoComplete="off" />
          <div className="field">
            <label htmlFor="order-advance-method">Paid by</label>
            <select id="order-advance-method" value={advance.method} onChange={(event) => { touch(); setAdvance((old) => ({ ...old, method: event.target.value })) }}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="other">Other</option>
            </select>
          </div>
          <Field label="Reference (optional)" id="order-advance-reference" value={advance.reference} onChange={(event) => { touch(); setAdvance((old) => ({ ...old, reference: event.target.value })) }} autoComplete="off" />
        </div>
      </section>

      <Notice kind="error">{error}</Notice>
      <div className="row-actions">
        <button type="button" className="button" disabled={busy} onClick={save}>{busy ? 'Saving...' : 'Book the order'}</button>
      </div>
    </>
  )
}
