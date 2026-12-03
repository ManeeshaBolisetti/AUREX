import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatDate, formatGrams, formatRupees } from '../../money'

const KIND_NAMES = { cash_purchase: 'Bought for cash', exchange: 'Exchanged', advance_credit: 'Kept as credit' }
const PURPOSE_NAMES = { advance: 'Advance', payment: 'Payment', refund: 'Refund' }
const METHOD_NAMES = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', other: 'Other' }
const money = (paise) => `Rs. ${formatRupees(paise)}`

// One customer: details (editable), the amounts they owe or paid, and every invoice, order,
// payment and old gold exchange, read from the real records.
export default function CustomerProfile({ id, onBack, onChanged }) {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState({})
  const [error, setError] = useState('')
  const [duplicate, setDuplicate] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stillShown = true
    apiRequest(`/api/customers/${id}`)
      .then((answer) => { if (stillShown) { setData(answer); setLoadError('') } })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [id, reloadNumber])

  if (loadError) return <><button type="button" className="link-button" onClick={onBack}>Back to customers</button><Notice kind="error">{loadError}</Notice></>
  if (!data) return <p className="muted">Loading...</p>
  const { customer, totals } = data

  const update = (field) => (event) => {
    setDuplicate('')
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  async function send(changes, doneMessage) {
    setError('')
    setBusy(true)
    try {
      await apiRequest(`/api/customers/${id}`, { method: 'PATCH', body: { expectedVersion: customer.version, ...changes } })
      setEditing(false)
      setDuplicate('')
      setMessage(doneMessage)
      setReloadNumber((number) => number + 1)
      onChanged()
    } catch (problem) {
      if (problem.code === 'DUPLICATE_MOBILE') setDuplicate(problem.message)
      else setError(problem.message)
      if (problem.status === 409 && problem.code === 'CUSTOMER_CHANGED') setReloadNumber((number) => number + 1)
    } finally {
      setBusy(false)
    }
  }

  const startEdit = () => {
    setForm({ name: customer.name, mobile: customer.mobile || '', address: customer.address || '', notes: customer.notes || '' })
    setError('')
    setMessage('')
    setEditing(true)
  }
  const save = (allowDuplicateMobile) => send({ ...form, ...(allowDuplicateMobile ? { allowDuplicateMobile: true } : {}) }, 'Saved.')

  return (
    <>
      <button type="button" className="link-button" onClick={onBack}>Back to customers</button>
      <section className="card">
        <h2>{customer.name} {!customer.isActive && <span className="badge badge-failed">Switched off</span>}</h2>
        <dl className="facts">
          <dt>Mobile</dt><dd>{customer.mobile || '-'}</dd>
          <dt>Address</dt><dd>{customer.address || '-'}</dd>
          <dt>Notes</dt><dd>{customer.notes || '-'}</dd>
          <dt>Registered</dt><dd>{formatDate(customer.registeredOn)}</dd>
        </dl>
        <div className="row-actions">
          <button type="button" className="link-button" onClick={startEdit}>Edit details</button>
          <button type="button" className="link-button" onClick={() => send({ isActive: !customer.isActive }, customer.isActive ? 'The customer was switched off.' : 'The customer was switched on.')}>
            {customer.isActive ? 'Switch off' : 'Switch on'}
          </button>
        </div>
      </section>

      <Notice kind="success">{message}</Notice>
      <Notice kind="error">{error}</Notice>

      {editing && (
        <form className="card" onSubmit={(event) => { event.preventDefault(); save(false) }}>
          <h2>Edit details</h2>
          <div className="fields-row fields-row-4">
            <Field label="Name" id="edit-customer-name" value={form.name} onChange={update('name')} required />
            <Field label="Mobile number" id="edit-customer-mobile" value={form.mobile} onChange={update('mobile')} inputMode="tel" />
            <Field label="Address" id="edit-customer-address" value={form.address} onChange={update('address')} />
            <Field label="Notes" id="edit-customer-notes" value={form.notes} onChange={update('notes')} />
          </div>
          {duplicate && (
            <Notice kind="info">
              {duplicate} Change the number, or{' '}
              <button type="button" className="link-button" onClick={() => save(true)} disabled={busy}>Save anyway</button>.
            </Notice>
          )}
          <div className="row-actions">
            <button type="submit" className="button" disabled={busy}>Save</button>
            <button type="button" className="link-button" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </form>
      )}

      <section className="card">
        <h2>Account</h2>
        <dl className="facts">
          <dt>Still to pay</dt><dd><strong>{money(totals.outstandingPaise)}</strong></dd>
          <dt>Invoiced in total</dt><dd>{money(totals.invoicedPaise)} ({totals.invoiceCount} invoice{totals.invoiceCount === 1 ? '' : 's'})</dd>
          <dt>Advances received</dt><dd>{money(totals.advancesReceivedPaise)}</dd>
          <dt>Orders</dt><dd>{totals.orderCount}</dd>
        </dl>
      </section>

      <section className="card">
        <h2>Invoices</h2>
        {data.invoices.length === 0 ? <p className="muted">No invoices yet.</p> : (
          <table>
            <thead><tr><th>Number</th><th>Date</th><th>Status</th><th className="number-cell">Total</th><th className="number-cell">Received</th><th className="number-cell">Balance</th></tr></thead>
            <tbody>
              {data.invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>{invoice.number}</td>
                  <td>{formatDate(invoice.date)}</td>
                  <td><span className={`badge ${invoice.status === 'issued' ? 'badge-connected' : 'badge-failed'}`}>{invoice.status}</span></td>
                  <td className="number-cell">{money(invoice.totalPaise)}</td>
                  <td className="number-cell">{money(invoice.receivedPaise)}</td>
                  <td className="number-cell">{invoice.status === 'issued' ? money(invoice.balancePaise) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>Orders</h2>
        {data.orders.length === 0 ? <p className="muted">No orders yet.</p> : (
          <table>
            <thead><tr><th>Number</th><th>Booked</th><th>Status</th><th>Expected delivery</th></tr></thead>
            <tbody>
              {data.orders.map((order) => (
                <tr key={order.id}><td>{order.number}</td><td>{formatDate(order.date)}</td><td>{order.status.replace('_', ' ')}</td><td>{order.expectedDeliveryDate ? formatDate(order.expectedDeliveryDate) : '-'}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>Payments</h2>
        {data.payments.length === 0 ? <p className="muted">No payments yet.</p> : (
          <table>
            <thead><tr><th>Date</th><th>Kind</th><th>Method</th><th className="number-cell">Amount</th></tr></thead>
            <tbody>
              {data.payments.map((payment) => (
                <tr key={payment.id}>
                  <td>{formatDate(payment.paidOn)}</td>
                  <td>{PURPOSE_NAMES[payment.purpose]}{payment.direction === 'out' ? ' (paid out)' : ''}</td>
                  <td>{METHOD_NAMES[payment.method]}</td>
                  <td className="number-cell">{payment.direction === 'out' ? '-' : ''}{money(payment.amountPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>Old gold</h2>
        {data.oldGold.length === 0 ? <p className="muted">No old gold exchanges yet.</p> : (
          <table>
            <thead><tr><th>Date</th><th>Kind</th><th>Metal</th><th className="number-cell">Net weight (g)</th><th className="number-cell">Value</th><th>Status</th></tr></thead>
            <tbody>
              {data.oldGold.map((entry) => (
                <tr key={entry.id}>
                  <td>{formatDate(entry.date)}</td><td>{KIND_NAMES[entry.kind]}</td><td>{entry.metal}</td>
                  <td className="number-cell">{formatGrams(entry.netWeightMg)}</td><td className="number-cell">{money(entry.finalValuePaise)}</td><td>{entry.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
