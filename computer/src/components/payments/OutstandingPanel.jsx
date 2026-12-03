import { useEffect, useState } from 'react'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatDate, formatRupees } from '../../money'

// Customers who still owe money on issued invoices, largest first. The amounts are worked out
// from the invoices and payments, never typed.
export default function OutstandingPanel({ reloadKey }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let stillShown = true
    apiRequest('/api/payments/outstanding')
      .then((answer) => { if (stillShown) { setData(answer); setError('') } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [reloadKey])

  return (
    <section className="card">
      <h2>Customers who still owe</h2>
      <Notice kind="error">{error}</Notice>
      {!data && !error && <p className="muted">Loading...</p>}
      {data && data.customers.length === 0 && <p className="muted">Nobody owes anything.</p>}
      {data && data.customers.length > 0 && (
        <>
          <p><strong>Total still to be received: Rs. {formatRupees(data.totalPaise)}</strong></p>
          <table>
            <thead><tr><th>Customer</th><th>Mobile</th><th className="number-cell">Unpaid invoices</th><th>Oldest invoice</th><th className="number-cell">Still to pay</th></tr></thead>
            <tbody>
              {data.customers.map((customer) => (
                <tr key={customer.customerId}>
                  <td>{customer.name}</td>
                  <td>{customer.mobile || '-'}</td>
                  <td className="number-cell">{customer.invoiceCount}</td>
                  <td>{formatDate(customer.oldestInvoiceDate)}</td>
                  <td className="number-cell">Rs. {formatRupees(customer.balancePaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint">To take a payment, open the invoice on the Invoices page and click Record a payment.</p>
        </>
      )}
    </section>
  )
}
