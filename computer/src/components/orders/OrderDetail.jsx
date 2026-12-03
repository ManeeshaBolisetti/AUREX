import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import PaymentForm from '../payments/PaymentForm'
import OrderItemForm from './OrderItemForm'
import { MAKING_NAMES, STATUS_CLASS, STATUS_NAMES } from './describe'
import { newLineKey } from '../billing/buildLines'
import { apiRequest } from '../../api/client'
import { formatDate, formatGrams, formatRupees } from '../../money'

const money = (paise) => `Rs. ${formatRupees(paise)}`
const OPEN = ['new', 'in_progress', 'ready']
const NEXT = { new: ['in_progress', 'ready', 'cancelled'], in_progress: ['new', 'ready', 'cancelled'], ready: ['in_progress', 'delivered', 'cancelled'] }
const STAGE_BUTTONS = { new: 'Back to new', in_progress: 'Start work', ready: 'Mark ready', delivered: 'Mark delivered', cancelled: 'Cancel the order' }

// One order: its items, advance, stage and history. Staff move it through the stages here; it can
// be marked delivered only after an invoice has been issued for it.
export default function OrderDetail({ id, onBack, onChanged, onMakeInvoice }) {
  const [data, setData] = useState(null)
  const [purities, setPurities] = useState([])
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [stage, setStage] = useState(null)
  const [stageText, setStageText] = useState('')
  const [editing, setEditing] = useState(null)
  const [paymentForm, setPaymentForm] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stillShown = true
    Promise.all([apiRequest(`/api/orders/${id}`), apiRequest('/api/rates/purities')])
      .then(([detail, purityAnswer]) => { if (stillShown) { setData(detail); setPurities(purityAnswer.purities); setLoadError('') } })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [id, reloadNumber])

  if (loadError) return <><button type="button" className="link-button" onClick={onBack}>Back to orders</button><Notice kind="error">{loadError}</Notice></>
  if (!data) return <p className="muted">Loading...</p>
  const { order, items, history, invoices } = data
  const open = OPEN.includes(order.status)
  const reload = () => { setReloadNumber((number) => number + 1); onChanged() }

  async function send(path, method, body, doneMessage) {
    setError('')
    setBusy(true)
    try {
      await apiRequest(`/api/orders/${id}${path}`, { method, body: { expectedVersion: order.version, ...body } })
      setMessage(doneMessage)
      reload()
      return true
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 409) setReloadNumber((number) => number + 1)
      return false
    } finally {
      setBusy(false)
    }
  }

  async function changeStage(event) {
    event.preventDefault()
    if (stage === 'cancelled' && !stageText.trim()) return setError('Enter a reason for cancelling the order.')
    const done = await send('/status', 'POST', { status: stage, ...(stage === 'cancelled' ? { reason: stageText.trim() } : { note: stageText.trim() || undefined }) }, `The order is now ${STATUS_NAMES[stage].toLowerCase()}.`)
    if (done) { setStage(null); setStageText('') }
  }

  function makeInvoice() {
    onMakeInvoice({
      customer: { id: order.customerId, name: order.customerName, mobile: order.customerMobile },
      orderId: order.id,
      orderNumber: order.number,
      advanceAvailablePaise: order.advanceAvailablePaise,
      lines: items.filter((item) => !item.billed).map((item) => ({
        key: newLineKey(),
        kind: 'custom',
        description: item.description,
        metalCode: item.metalCode,
        purity: item.purity,
        grossText: formatGrams(item.expectedWeightMg),
        stoneText: '',
        rateText: '',
        makingMethod: item.makingMethod,
        makingText: item.makingMethod === 'percentage' ? (item.makingRateValue / 100).toFixed(2) : formatRupees(item.makingRateValue).replace(/,/g, ''),
        orderItemId: item.id,
        fixedPricePaise: item.priceType === 'fixed' ? item.amountPaise : undefined,
      })),
    })
  }

  const unbilled = items.filter((item) => !item.billed)
  return (
    <>
      <button type="button" className="link-button" onClick={onBack}>Back to orders</button>
      <section className="card">
        <h2>{order.number} <span className={`badge ${STATUS_CLASS[order.status]}`}>{STATUS_NAMES[order.status]}</span></h2>
        <dl className="facts">
          <dt>Customer</dt><dd>{order.customerName}{order.customerMobile ? ` (${order.customerMobile})` : ''}</dd>
          <dt>Booked</dt><dd>{formatDate(order.date)} by {order.createdBy || '-'}</dd>
          <dt>Expected delivery</dt><dd>{order.expectedDeliveryDate ? formatDate(order.expectedDeliveryDate) : 'Not set'}</dd>
          {order.deliveredOn && <><dt>Delivered on</dt><dd>{formatDate(order.deliveredOn)}</dd></>}
          {order.cancelReason && <><dt>Cancelled because</dt><dd>{order.cancelReason}</dd></>}
          {order.notes && <><dt>Notes</dt><dd>{order.notes}</dd></>}
          <dt>Quoted for the items</dt><dd>{money(order.quotedPaise)} <span className="hint">(estimated prices are not final)</span></dd>
          <dt>Advance held</dt><dd><strong>{money(order.advanceAvailablePaise)}</strong> (of {money(order.advanceTakenPaise)} taken)</dd>
        </dl>
        {open && (
          <div className="row-actions">
            {NEXT[order.status].map((next) => (
              <button key={next} type="button" className={next === 'delivered' ? 'button' : 'link-button'} onClick={() => { setStage(next); setStageText(''); setError(''); setMessage('') }}>{STAGE_BUTTONS[next]}</button>
            ))}
            {unbilled.length > 0 && <button type="button" className="link-button" onClick={makeInvoice}>Make invoice</button>}
          </div>
        )}
        {order.status === 'cancelled' && order.advanceAvailablePaise > 0 && (
          <p className="hint">This order is cancelled but {money(order.advanceAvailablePaise)} of the advance is still held. Decide whether to give some or all of it back (Give back the advance below).</p>
        )}
      </section>

      <Notice kind="success">{message}</Notice>
      <Notice kind="error">{error}</Notice>

      {stage && (
        <form className="card" onSubmit={changeStage}>
          <h2>{STAGE_BUTTONS[stage]}</h2>
          {stage === 'delivered' && <p className="muted">An order can be marked delivered only after an invoice has been issued for it.</p>}
          {stage === 'cancelled' && <p className="muted">Cancelling does not give the advance back. You decide that separately.</p>}
          <Field label={stage === 'cancelled' ? 'Reason' : 'Note (optional)'} id="order-stage-text" value={stageText} onChange={(event) => setStageText(event.target.value)} autoComplete="off" />
          <div className="row-actions">
            <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
            <button type="button" className="link-button" onClick={() => setStage(null)}>Cancel</button>
          </div>
        </form>
      )}

      <section className="card">
        <h2>Items</h2>
        <table>
          <thead><tr><th>#</th><th>Item</th><th>Metal</th><th className="number-cell">Expected (g)</th><th>Making charge</th><th>Price</th><th>Invoice</th><th /></tr></thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td>{item.lineNo}</td>
                <td>{item.description}</td>
                <td>{item.metal} {item.purity}</td>
                <td className="number-cell">{formatGrams(item.expectedWeightMg)}</td>
                <td>{MAKING_NAMES[item.makingMethod].split(' (')[0]}: {item.makingMethod === 'percentage' ? `${(item.makingRateValue / 100).toFixed(2)}%` : money(item.makingRateValue)}</td>
                <td>{item.priceType === 'fixed' ? 'Fixed' : 'Estimated'}{item.amountPaise ? `: ${money(item.amountPaise)}` : ''}</td>
                <td>{item.billed ? <span className="badge badge-connected">Invoiced</span> : '-'}</td>
                <td>{open && !item.billed && <button type="button" className="link-button" onClick={() => setEditing(item.id)} aria-label={`Edit item ${item.lineNo}`}>Edit</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {open && <div className="row-actions"><button type="button" className="link-button" onClick={() => setEditing('new')}>Add another item</button></div>}
      </section>

      {editing && (
        <section className="card">
          <h2>{editing === 'new' ? 'Add an item' : 'Change the item'}</h2>
          <OrderItemForm
            key={editing}
            item={editing === 'new' ? null : items.find((item) => item.id === editing)}
            purities={purities}
            submitLabel="Save item"
            onCancel={() => setEditing(null)}
            onSubmit={async (item) => {
              const done = editing === 'new'
                ? await send('/items', 'POST', { item }, 'The item was added.')
                : await send(`/items/${editing}`, 'PUT', { item }, 'The item was changed.')
              if (done) setEditing(null)
            }}
          />
        </section>
      )}

      {open && (
        <div className="row-actions">
          <button type="button" className="link-button" onClick={() => { setPaymentForm('advance'); setMessage('') }}>Take an advance</button>
          {order.advanceAvailablePaise > 0 && <button type="button" className="link-button" onClick={() => { setPaymentForm('refund'); setMessage('') }}>Give back some advance</button>}
        </div>
      )}
      {!open && order.advanceAvailablePaise > 0 && order.status === 'cancelled' && (
        <div className="row-actions"><button type="button" className="link-button" onClick={() => { setPaymentForm('refund'); setMessage('') }}>Give back the advance</button></div>
      )}
      {paymentForm === 'advance' && (
        <PaymentForm title="Take an advance" submitLabel="Save advance" target={{ kind: 'advance', orderId: id }} onCancel={() => setPaymentForm(null)} onDone={() => { setPaymentForm(null); setMessage('The advance was saved.'); reload() }} />
      )}
      {paymentForm === 'refund' && (
        <PaymentForm title="Give back advance" submitLabel="Save refund" target={{ kind: 'refund', orderId: id }} maxPaise={order.advanceAvailablePaise} maxLabel="the advance still held" onCancel={() => setPaymentForm(null)} onDone={() => { setPaymentForm(null); setMessage('The refund was saved.'); reload() }} />
      )}

      {invoices.length > 0 && (
        <section className="card">
          <h2>Invoices for this order</h2>
          <table>
            <thead><tr><th>Number</th><th>Status</th><th className="number-cell">Total</th><th className="number-cell">Balance due</th></tr></thead>
            <tbody>
              {invoices.map((invoice) => (
                <tr key={invoice.id}><td>{invoice.number}</td><td>{invoice.status}</td><td className="number-cell">{money(invoice.totalPaise)}</td><td className="number-cell">{invoice.status === 'issued' ? money(invoice.balancePaise) : '-'}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="card">
        <h2>History</h2>
        <table>
          <thead><tr><th>When</th><th>Stage</th><th>Note</th><th>By</th></tr></thead>
          <tbody>
            {history.map((entry) => (
              <tr key={entry.id}>
                <td>{new Date(entry.at).toLocaleString()}</td>
                <td>{entry.from ? `${STATUS_NAMES[entry.from]} to ${STATUS_NAMES[entry.to]}` : STATUS_NAMES[entry.to]}</td>
                <td>{entry.note || ''}</td>
                <td>{entry.by || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
