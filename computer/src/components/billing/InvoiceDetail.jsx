import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatDate, formatGrams, formatRupees } from '../../money'
import { downloadPdf, openPdf } from './pdf'
import { makingText } from './describe'
import PaymentForm from '../payments/PaymentForm'
import PaymentTable from '../payments/PaymentTable'

const money = (paise) => `Rs. ${formatRupees(paise)}`

// A saved invoice: every figure as it was issued, the payments, the PDF, and cancellation.
export default function InvoiceDetail({ id, onBack, onChanged }) {
  const [data, setData] = useState(null)
  const [paymentRows, setPaymentRows] = useState([])
  const [paymentForm, setPaymentForm] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stillShown = true
    Promise.all([apiRequest(`/api/invoices/${id}`), apiRequest(`/api/payments?invoiceId=${id}&limit=100`)])
      .then(([answer, paymentAnswer]) => { if (stillShown) { setData(answer); setPaymentRows(paymentAnswer.payments); setLoadError('') } })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [id, reloadNumber])

  if (loadError) return <><button type="button" className="link-button" onClick={onBack}>Back to invoices</button><Notice kind="error">{loadError}</Notice></>
  if (!data) return <p className="muted">Loading...</p>
  const { invoice, lines, oldGold = [] } = data

  const reload = () => { setReloadNumber((number) => number + 1); onChanged() }

  async function pdf(action) {
    setError('')
    try {
      if (action === 'open') await openPdf(id)
      else await downloadPdf(id, invoice.number)
    } catch (problem) {
      setError(problem.message)
    }
  }

  async function cancelInvoice(event) {
    event.preventDefault()
    setError('')
    if (!reason.trim()) return setError('Enter a reason.')
    setBusy(true)
    try {
      await apiRequest(`/api/invoices/${id}/cancel`, { method: 'POST', body: { reason: reason.trim() } })
      setCancelling(false)
      setReason('')
      setMessage('The invoice was cancelled and its stock put back.')
      setReloadNumber((number) => number + 1)
      onChanged()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="link-button" onClick={onBack}>Back to invoices</button>
      <section className="card">
        <h2>{invoice.number} <span className={`badge ${invoice.status === 'issued' ? 'badge-connected' : 'badge-failed'}`}>{invoice.status}</span></h2>
        <dl className="facts">
          <dt>Customer</dt><dd>{invoice.customer.name}{invoice.customer.mobile ? ` (${invoice.customer.mobile})` : ''}</dd>
          <dt>Date</dt><dd>{formatDate(invoice.date)}</dd>
          {invoice.estimateNumber && <><dt>From estimate</dt><dd>{invoice.estimateNumber}</dd></>}
          <dt>Issued by</dt><dd>{invoice.createdBy || '-'}</dd>
          {invoice.notes && <><dt>Notes</dt><dd>{invoice.notes}</dd></>}
          {invoice.status === 'cancelled' && <><dt>Cancelled</dt><dd>{invoice.cancelReason} ({invoice.cancelledBy || '-'}, {new Date(invoice.cancelledAt).toLocaleString()})</dd></>}
        </dl>
        <div className="row-actions">
          <button type="button" className="button" onClick={() => pdf('open')}>View / print PDF</button>
          <button type="button" className="link-button" onClick={() => pdf('download')}>Download PDF</button>
          {invoice.status === 'issued' && invoice.balancePaise > 0 && <button type="button" className="link-button" onClick={() => { setPaymentForm('pay'); setMessage('') }}>Record a payment</button>}
          {invoice.receivedPaise > 0 && <button type="button" className="link-button" onClick={() => { setPaymentForm('refund'); setMessage('') }}>Give a refund</button>}
          {invoice.status === 'issued' && <button type="button" className="link-button" onClick={() => { setCancelling(true); setError(''); setMessage('') }}>Cancel invoice</button>}
        </div>
      </section>

      <Notice kind="success">{message}</Notice>
      <Notice kind="error">{error}</Notice>

      {paymentForm === 'pay' && (
        <PaymentForm
          title="Record a payment"
          submitLabel="Save payment"
          target={{ kind: 'invoice_payment', invoiceId: id }}
          maxPaise={invoice.balancePaise}
          maxLabel="the balance due"
          onCancel={() => setPaymentForm(null)}
          onDone={() => { setPaymentForm(null); setMessage('The payment was saved.'); reload() }}
        />
      )}
      {paymentForm === 'refund' && (
        <PaymentForm
          title="Give a refund"
          submitLabel="Save refund"
          target={{ kind: 'refund', invoiceId: id }}
          maxPaise={invoice.receivedPaise}
          maxLabel="received so far"
          onCancel={() => setPaymentForm(null)}
          onDone={() => { setPaymentForm(null); setMessage('The refund was saved.'); reload() }}
        />
      )}

      {cancelling && (
        <form className="card" onSubmit={cancelInvoice}>
          <h2>Cancel this invoice</h2>
          <p className="muted">The invoice stays on record. The pieces and metal go back into stock. An invoice that has received money must be refunded first.</p>
          <Field label="Reason" id="cancel-reason" value={reason} onChange={(event) => setReason(event.target.value)} autoComplete="off" />
          <div className="row-actions">
            <button type="submit" className="button" disabled={busy}>{busy ? 'Cancelling...' : 'Cancel the invoice'}</button>
            <button type="button" className="link-button" onClick={() => setCancelling(false)}>Keep it</button>
          </div>
        </form>
      )}

      <section className="card">
        <h2>Items</h2>
        <table>
          <thead>
            <tr><th>#</th><th>Item</th><th>Metal</th><th className="number-cell">Gross (g)</th><th className="number-cell">Stone (g)</th><th className="number-cell">Net (g)</th><th className="number-cell">Rate per g</th><th className="number-cell">Metal value</th><th className="number-cell">Making</th><th className="number-cell">Total</th></tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.lineNo}>
                <td>{line.lineNo}</td>
                <td>{line.code ? `${line.code} ` : ''}{line.description}</td>
                <td>{line.metal} {line.purity}</td>
                <td className="number-cell">{formatGrams(line.grossWeightMg)}</td>
                <td className="number-cell">{formatGrams(line.stoneWeightMg)}</td>
                <td className="number-cell">{formatGrams(line.netWeightMg)}</td>
                <td className="number-cell">{money(line.ratePerGramPaise)}<div className="hint">dated {formatDate(line.rateDate)}</div></td>
                <td className="number-cell">{money(line.metalValuePaise)}</td>
                <td className="number-cell">{money(line.makingChargePaise)}<div className="hint">{makingText(line)}</div></td>
                <td className="number-cell">{money(line.lineTotalPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Amounts</h2>
        <dl className="facts">
          <dt>Items total</dt><dd>{money(invoice.itemsTotalPaise)}</dd>
          {invoice.discountPaise > 0 && <><dt>Discount</dt><dd>- {money(invoice.discountPaise)}</dd></>}
          {invoice.otherChargesPaise > 0 && <><dt>Other charges</dt><dd>{money(invoice.otherChargesPaise)}</dd></>}
          {invoice.taxAmountPaise > 0 && <><dt>Tax</dt><dd>{money(invoice.taxAmountPaise)}</dd></>}
          <dt><strong>Invoice total</strong></dt><dd><strong>{money(invoice.totalPaise)}</strong></dd>
          {invoice.exchangeCreditPaise > 0 && <><dt>Old gold credit</dt><dd>- {money(invoice.exchangeCreditPaise)}{oldGold.length > 0 && <div className="hint">{oldGold.map((entry) => `${entry.metal}, ${formatGrams(entry.netWeightMg)} g`).join('; ')}</div>}</dd></>}
          {invoice.advanceAppliedPaise > 0 && <><dt>Advance applied</dt><dd>- {money(invoice.advanceAppliedPaise)}</dd></>}
          <dt>Received</dt><dd>{money(invoice.receivedPaise)}</dd>
          <dt><strong>{invoice.status === 'issued' ? 'Balance due' : 'Balance'}</strong></dt><dd><strong>{money(invoice.balancePaise)}</strong></dd>
        </dl>
      </section>

      <section className="card">
        <h2>Payments</h2>
        <PaymentTable payments={paymentRows} onChanged={reload} showParty={false} />
      </section>
    </>
  )
}
