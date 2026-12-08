import { useEffect, useState } from 'react'
import Notice from '../components/Notice'
import PairComputerForm from '../components/PairComputerForm'
import OrderDetail from '../components/orders/OrderDetail'
import OrderForm from '../components/orders/OrderForm'
import { STATUS_CLASS, STATUS_NAMES } from '../components/orders/describe'
import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'
import { formatDate, formatRupees } from '../money'

// Orders: pending (new, in progress, ready) and completed (delivered, cancelled) are shown apart.
// Orders are booked and changed on an approved shop computer only. "draft" is a new order the\r\n// assistant prepared (customer, notes, delivery date): it opens the New order screen filled in.
export default function OrdersPage({ onMakeInvoice, draft, onDraftUsed }) {
  const { computerApproved } = useAuth()
  if (!computerApproved) return <PairComputerForm />
  return <OrdersWork onMakeInvoice={onMakeInvoice} draft={draft} onDraftUsed={onDraftUsed} />
}

function OrdersWork({ onMakeInvoice, draft, onDraftUsed }) {
  const [view, setView] = useState(draft ? { name: 'new', initial: draft } : { name: 'list' })
  const [group, setGroup] = useState('pending')
  const [search, setSearch] = useState('')
  const [orders, setOrders] = useState(null)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => { if (draft && onDraftUsed) onDraftUsed() }, [draft, onDraftUsed])

  useEffect(() => {
    if (view.name !== 'list') return undefined
    let stillShown = true
    const query = new URLSearchParams({ group, limit: '100' })
    if (search.trim()) query.set('search', search.trim())
    apiRequest(`/api/orders?${query}`)
      .then((data) => { if (stillShown) { setOrders(data.orders); setError('') } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [view.name, group, search, reloadKey])

  const changed = () => setReloadKey((key) => key + 1)
  if (view.name === 'new') return <OrderForm initial={view.initial} onCancel={() => setView({ name: 'list' })} onSaved={(result) => { changed(); setView({ name: 'detail', id: result.order.id }) }} />
  if (view.name === 'detail') return <OrderDetail key={view.id} id={view.id} onBack={() => setView({ name: 'list' })} onChanged={changed} onMakeInvoice={onMakeInvoice} />

  return (
    <>
      <h1>Orders</h1>
      <p className="muted">Custom jewellery orders. An order adds nothing to stock. It can be marked delivered only after its invoice has been issued.</p>
      <div className="row-actions"><button type="button" className="button" onClick={() => setView({ name: 'new' })}>New order</button></div>
      <nav className="tabs" aria-label="Orders">
        <button type="button" className={group === 'pending' ? 'tab active' : 'tab'} onClick={() => setGroup('pending')}>Pending</button>
        <button type="button" className={group === 'completed' ? 'tab active' : 'tab'} onClick={() => setGroup('completed')}>Completed</button>
      </nav>
      <section className="card">
        <h2>{group === 'pending' ? 'Pending orders' : 'Completed orders'}</h2>
        <div className="field">
          <label htmlFor="order-search">Search by number or customer</label>
          <input id="order-search" value={search} onChange={(event) => setSearch(event.target.value)} autoComplete="off" />
        </div>
        <Notice kind="error">{error}</Notice>
        {!orders && !error && <p className="muted">Loading...</p>}
        {orders && orders.length === 0 && <p className="muted">{group === 'pending' ? 'No pending orders.' : 'No completed orders.'}</p>}
        {orders && orders.length > 0 && (
          <table>
            <thead><tr><th>Number</th><th>Customer</th><th>Booked</th><th>Expected delivery</th><th>Items</th><th className="number-cell">Quoted</th><th>Stage</th><th /></tr></thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id}>
                  <td>{order.number}</td>
                  <td>{order.customerName}</td>
                  <td>{formatDate(order.date)}</td>
                  <td>{order.expectedDeliveryDate ? formatDate(order.expectedDeliveryDate) : '-'}</td>
                  <td>{order.itemCount}</td>
                  <td className="number-cell">Rs. {formatRupees(order.quotedPaise)}</td>
                  <td><span className={`badge ${STATUS_CLASS[order.status]}`}>{STATUS_NAMES[order.status]}</span></td>
                  <td><button type="button" className="link-button" onClick={() => setView({ name: 'detail', id: order.id })} aria-label={`Open ${order.number}`}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}
