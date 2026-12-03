import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import PaymentForm from './PaymentForm'
import { METHOD_NAMES } from './describe'
import { apiRequest } from '../../api/client'
import { formatDate, formatRupees, parseRupeesToPaise, todayText } from '../../money'
import { useRequestCode } from '../../useRequestCode'

const money = (paise) => `Rs. ${formatRupees(paise)}`

// Suppliers: add a supplier, record the bills received from them, pay them, and see what is still
// owed. A supplier is never deleted: it can be switched off.
export default function SuppliersPanel({ onChanged, reloadKey }) {
  const [suppliers, setSuppliers] = useState(null)
  const [error, setError] = useState('')
  const [openId, setOpenId] = useState(null)
  const [reloadNumber, setReloadNumber] = useState(0)
  const [showOff, setShowOff] = useState(false)

  useEffect(() => {
    let stillShown = true
    apiRequest(`/api/suppliers${showOff ? '?includeInactive=true' : ''}`)
      .then((answer) => { if (stillShown) { setSuppliers(answer.suppliers); setError('') } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [showOff, reloadNumber, reloadKey])

  const changed = () => { setReloadNumber((number) => number + 1); onChanged() }

  if (openId) return <SupplierProfile key={openId} id={openId} onBack={() => setOpenId(null)} onChanged={changed} />
  return (
    <>
      <NewSupplierForm onCreated={changed} />
      <section className="card">
        <h2>Suppliers</h2>
        <p><label><input type="checkbox" checked={showOff} onChange={(event) => setShowOff(event.target.checked)} /> Show switched-off suppliers</label></p>
        <Notice kind="error">{error}</Notice>
        {!suppliers && !error && <p className="muted">Loading...</p>}
        {suppliers && suppliers.length === 0 && <p className="muted">No suppliers yet.</p>}
        {suppliers && suppliers.length > 0 && (
          <table>
            <thead><tr><th>Name</th><th>Contact</th><th className="number-cell">We owe them</th><th /></tr></thead>
            <tbody>
              {suppliers.map((supplier) => (
                <tr key={supplier.id}>
                  <td>{supplier.name}{!supplier.isActive && <span className="badge badge-failed">Switched off</span>}</td>
                  <td>{supplier.contactNumber || '-'}</td>
                  <td className="number-cell">{supplier.owedPaise < 0 ? `They owe us ${money(-supplier.owedPaise)}` : money(supplier.owedPaise)}</td>
                  <td><button type="button" className="link-button" onClick={() => setOpenId(supplier.id)} aria-label={`Open ${supplier.name}`}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}

function NewSupplierForm({ onCreated }) {
  const [form, setForm] = useState({ name: '', contactNumber: '', address: '' })
  const [error, setError] = useState('')
  const code = useRequestCode()

  const update = (field) => (event) => {
    code.renew()
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  async function save(event) {
    event.preventDefault()
    setError('')
    try {
      await apiRequest('/api/suppliers', { method: 'POST', body: { idempotencyKey: code.current(), name: form.name, contactNumber: form.contactNumber.trim() || undefined, address: form.address.trim() || undefined } })
      code.renew()
      setForm({ name: '', contactNumber: '', address: '' })
      onCreated()
    } catch (problem) {
      setError(problem.message)
    }
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>Add a supplier</h2>
      <div className="fields-row">
        <Field label="Supplier name" id="supplier-name" value={form.name} onChange={update('name')} autoComplete="off" required />
        <Field label="Contact number (optional)" id="supplier-contact" value={form.contactNumber} onChange={update('contactNumber')} autoComplete="off" />
        <Field label="Address (optional)" id="supplier-address" value={form.address} onChange={update('address')} autoComplete="off" />
      </div>
      <Notice kind="error">{error}</Notice>
      <button type="submit" className="button">Save supplier</button>
    </form>
  )
}

function SupplierProfile({ id, onBack, onChanged }) {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [form, setForm] = useState(null)
  const [purchase, setPurchase] = useState({ type: 'purchase', total: '', reference: '', date: '', notes: '' })
  const [cancelling, setCancelling] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const code = useRequestCode()

  useEffect(() => {
    let stillShown = true
    apiRequest(`/api/suppliers/${id}`)
      .then((answer) => { if (stillShown) { setData(answer); setLoadError('') } })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [id, reloadNumber])

  if (loadError) return <><button type="button" className="link-button" onClick={onBack}>Back to suppliers</button><Notice kind="error">{loadError}</Notice></>
  if (!data) return <p className="muted">Loading...</p>
  const { supplier, purchases, payments } = data
  const reload = () => { setReloadNumber((number) => number + 1); onChanged() }

  async function addPurchase(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    const paise = parseRupeesToPaise(purchase.total)
    if (paise === null || paise < 1) return setError('Enter the bill total in rupees, more than zero, with at most 2 decimals.')
    try {
      await apiRequest(`/api/suppliers/${id}/purchases`, {
        method: 'POST',
        body: { idempotencyKey: code.current(), type: purchase.type, totalPaise: paise, referenceNo: purchase.reference.trim() || undefined, purchaseDate: purchase.date || undefined, notes: purchase.notes.trim() || undefined },
      })
      code.renew()
      setPurchase({ type: 'purchase', total: '', reference: '', date: '', notes: '' })
      setMessage('The bill was recorded.')
      reload()
    } catch (problem) {
      setError(problem.message)
    }
  }

  async function cancelPurchase(event) {
    event.preventDefault()
    setError('')
    if (!reason.trim()) return setError('Enter a reason.')
    try {
      await apiRequest(`/api/suppliers/purchases/${cancelling}/cancel`, { method: 'POST', body: { reason: reason.trim() } })
      setCancelling(null)
      setReason('')
      setMessage('The bill was cancelled.')
      reload()
    } catch (problem) {
      setError(problem.message)
    }
  }

  async function saveDetails(event) {
    event.preventDefault()
    setError('')
    try {
      await apiRequest(`/api/suppliers/${id}`, { method: 'PATCH', body: { expectedVersion: supplier.version, name: form.name, contactNumber: form.contactNumber, address: form.address, notes: form.notes } })
      setForm(null)
      setMessage('Saved.')
      reload()
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 409) reload()
    }
  }

  async function setActive(active) {
    setError('')
    try {
      await apiRequest(`/api/suppliers/${id}`, { method: 'PATCH', body: { expectedVersion: supplier.version, isActive: active } })
      setMessage(active ? 'The supplier was switched on.' : 'The supplier was switched off.')
      reload()
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 409) reload()
    }
  }

  const setP = (field) => (event) => { code.renew(); setPurchase((old) => ({ ...old, [field]: event.target.value })) }
  const owed = supplier.owedPaise

  return (
    <>
      <button type="button" className="link-button" onClick={onBack}>Back to suppliers</button>
      <section className="card">
        <h2>{supplier.name} {!supplier.isActive && <span className="badge badge-failed">Switched off</span>}</h2>
        <dl className="facts">
          <dt>Contact</dt><dd>{supplier.contactNumber || '-'}</dd>
          <dt>Address</dt><dd>{supplier.address || '-'}</dd>
          {supplier.notes && <><dt>Notes</dt><dd>{supplier.notes}</dd></>}
          <dt><strong>{owed < 0 ? 'They owe us' : 'We owe them'}</strong></dt><dd><strong>{money(Math.abs(owed))}</strong></dd>
        </dl>
        <div className="row-actions">
          <button type="button" className="link-button" onClick={() => { setForm({ name: supplier.name, contactNumber: supplier.contactNumber || '', address: supplier.address || '', notes: supplier.notes || '' }); setError(''); setMessage('') }}>Edit details</button>
          <button type="button" className="link-button" onClick={() => setActive(!supplier.isActive)}>{supplier.isActive ? 'Switch off' : 'Switch on'}</button>
        </div>
      </section>
      <Notice kind="success">{message}</Notice>
      <Notice kind="error">{error}</Notice>

      {form && (
        <form className="card" onSubmit={saveDetails}>
          <h2>Edit details</h2>
          <div className="fields-row fields-row-4">
            <Field label="Supplier name" id="edit-supplier-name" value={form.name} onChange={(event) => setForm((old) => ({ ...old, name: event.target.value }))} required />
            <Field label="Contact number" id="edit-supplier-contact" value={form.contactNumber} onChange={(event) => setForm((old) => ({ ...old, contactNumber: event.target.value }))} />
            <Field label="Address" id="edit-supplier-address" value={form.address} onChange={(event) => setForm((old) => ({ ...old, address: event.target.value }))} />
            <Field label="Notes" id="edit-supplier-notes" value={form.notes} onChange={(event) => setForm((old) => ({ ...old, notes: event.target.value }))} />
          </div>
          <div className="row-actions">
            <button type="submit" className="button">Save</button>
            <button type="button" className="link-button" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}

      <PaymentForm
        title="Pay this supplier"
        submitLabel="Save payment"
        target={{ kind: 'supplier_payment', supplierId: id }}
        onDone={() => { setMessage('The payment was saved.'); reload() }}
      />

      <form className="card" onSubmit={addPurchase}>
        <h2>Record a bill from this supplier</h2>
        <div className="fields-row fields-row-4">
          <div className="field">
            <label htmlFor="purchase-type">Kind</label>
            <select id="purchase-type" value={purchase.type} onChange={setP('type')}>
              <option value="purchase">Bill (we bought goods)</option>
              <option value="return">Return (we sent goods back)</option>
            </select>
          </div>
          <Field label="Bill total (Rs.)" id="purchase-total" value={purchase.total} onChange={setP('total')} inputMode="decimal" autoComplete="off" />
          <Field label="Bill number (optional)" id="purchase-reference" value={purchase.reference} onChange={setP('reference')} autoComplete="off" />
          <Field label="Date (optional)" id="purchase-date" type="date" value={purchase.date} max={todayText()} onChange={setP('date')} />
        </div>
        <p className="hint">This records what is owed. Add the pieces or metal you received to stock on the Stock page.</p>
        <button type="submit" className="button">Save bill</button>
      </form>

      {cancelling && (
        <form className="card" onSubmit={cancelPurchase}>
          <h2>Cancel a bill</h2>
          <Field label="Reason" id="cancel-purchase-reason" value={reason} onChange={(event) => setReason(event.target.value)} autoComplete="off" />
          <div className="row-actions">
            <button type="submit" className="button">Cancel the bill</button>
            <button type="button" className="link-button" onClick={() => setCancelling(null)}>Keep it</button>
          </div>
        </form>
      )}

      <section className="card">
        <h2>Bills</h2>
        {purchases.length === 0 ? <p className="muted">No bills yet.</p> : (
          <table>
            <thead><tr><th>Date</th><th>Kind</th><th>Bill number</th><th>Status</th><th className="number-cell">Total</th><th /></tr></thead>
            <tbody>
              {purchases.map((entry) => (
                <tr key={entry.id}>
                  <td>{formatDate(entry.date)}</td>
                  <td>{entry.type === 'return' ? 'Return' : 'Bill'}</td>
                  <td>{entry.referenceNo || '-'}</td>
                  <td><span className={`badge ${entry.status === 'active' ? 'badge-connected' : 'badge-failed'}`}>{entry.status}</span></td>
                  <td className="number-cell">{money(entry.totalPaise)}</td>
                  <td>{entry.status === 'active' && <button type="button" className="link-button" onClick={() => { setCancelling(entry.id); setError(''); setMessage('') }} aria-label={`Cancel bill ${entry.referenceNo || formatDate(entry.date)}`}>Cancel</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="card">
        <h2>Payments to this supplier</h2>
        {payments.length === 0 ? <p className="muted">No payments yet.</p> : (
          <table>
            <thead><tr><th>Date</th><th>Method</th><th>Reference</th><th className="number-cell">Amount</th></tr></thead>
            <tbody>
              {payments.map((payment) => (
                <tr key={payment.id}>
                  <td>{formatDate(payment.paidOn)}</td>
                  <td>{METHOD_NAMES[payment.method]}{payment.isReversal ? ' (reversal)' : ''}</td>
                  <td>{payment.reference || '-'}</td>
                  <td className="number-cell">{payment.direction === 'in' ? '-' : ''}{money(payment.amountPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="hint">To reverse a wrong payment, use the Payment history tab.</p>
      </section>
    </>
  )
}
