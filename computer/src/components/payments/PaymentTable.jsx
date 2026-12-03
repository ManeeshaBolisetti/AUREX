import { useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatDate, formatRupees } from '../../money'
import { METHOD_NAMES, paymentKind } from './describe'

// A table of payments with a "Reverse" button on rows that can still be reversed. Reversing adds
// an opposite row (with a reason); the original row stays in the history.
export default function PaymentTable({ payments, onChanged, showParty = true }) {
  const [reverseId, setReverseId] = useState(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function reverse(event) {
    event.preventDefault()
    setError('')
    if (!reason.trim()) return setError('Enter a reason.')
    setBusy(true)
    try {
      await apiRequest(`/api/payments/${reverseId}/reverse`, { method: 'POST', body: { reason: reason.trim() } })
      setReverseId(null)
      setReason('')
      setMessage('The payment was reversed.')
      onChanged()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  if (payments.length === 0) return <p className="muted">No payments yet.</p>
  return (
    <>
      <Notice kind="success">{message}</Notice>
      {reverseId && (
        <form className="card" onSubmit={reverse}>
          <h2>Reverse a payment</h2>
          <p className="muted">An opposite row is added; the original stays in the history.</p>
          <Field label="Reason for the reversal" id="reverse-payment-reason" value={reason} onChange={(event) => setReason(event.target.value)} autoComplete="off" />
          <Notice kind="error">{error}</Notice>
          <div className="row-actions">
            <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Reverse the payment'}</button>
            <button type="button" className="link-button" onClick={() => setReverseId(null)}>Cancel</button>
          </div>
        </form>
      )}
      <table>
        <thead>
          <tr><th>Date</th>{showParty && <th>Customer or supplier</th>}<th>Kind</th><th>For</th><th>Method</th><th>By</th><th className="number-cell">Amount</th><th /></tr>
        </thead>
        <tbody>
          {payments.map((payment) => (
            <tr key={payment.id}>
              <td>{formatDate(payment.paidOn)}</td>
              {showParty && <td>{payment.customerName || payment.supplierName || '-'}</td>}
              <td>{paymentKind(payment)}{payment.reversedByPaymentId && <span className="badge badge-checking">Reversed</span>}</td>
              <td>{payment.invoiceNumber || payment.orderNumber || (payment.supplierId ? 'Supplier bill' : '-')}</td>
              <td>{METHOD_NAMES[payment.method]}{payment.reference ? ` (${payment.reference})` : ''}</td>
              <td>{payment.createdBy || '-'}</td>
              <td className="number-cell">{payment.direction === 'out' ? '-' : ''}Rs. {formatRupees(payment.amountPaise)}</td>
              <td>
                {!payment.reversesPaymentId && !payment.reversedByPaymentId && (
                  <button type="button" className="link-button" onClick={() => { setReverseId(payment.id); setError(''); setMessage('') }} aria-label={`Reverse payment of Rs. ${formatRupees(payment.amountPaise)} on ${formatDate(payment.paidOn)}`}>Reverse</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
