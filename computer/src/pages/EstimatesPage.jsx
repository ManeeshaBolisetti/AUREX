import { useEffect, useState } from 'react'
import Field from '../components/Field'
import Notice from '../components/Notice'
import PairComputerForm from '../components/PairComputerForm'
import InvoiceBuilder from '../components/billing/InvoiceBuilder'
import { makingText } from '../components/billing/describe'
import { newLineKey } from '../components/billing/buildLines'
import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'
import { formatDate, formatGrams, formatRupees } from '../money'

const STATUS_CLASS = { issued: 'badge-connected', converted: 'badge-checking', cancelled: 'badge-failed' }
const plainRupees = (paise) => formatRupees(paise).replace(/,/g, '')
const money = (paise) => `Rs. ${formatRupees(paise)}`

// Estimates are saved price quotes. They change no stock and take no money. "onMakeInvoice"
// hands an estimate to the Invoices page.
export default function EstimatesPage({ onMakeInvoice }) {
  const { computerApproved } = useAuth()
  if (!computerApproved) return <PairComputerForm />
  return <EstimatesWork onMakeInvoice={onMakeInvoice} />
}

function EstimatesWork({ onMakeInvoice }) {
  const [view, setView] = useState({ name: 'list' })
  const [search, setSearch] = useState('')
  const [estimates, setEstimates] = useState(null)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (view.name !== 'list') return undefined
    let stillShown = true
    const query = new URLSearchParams({ limit: '100' })
    if (search.trim()) query.set('search', search.trim())
    apiRequest(`/api/estimates?${query}`)
      .then((data) => { if (stillShown) { setEstimates(data.estimates); setError('') } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [view.name, search, reloadKey])

  const changed = () => setReloadKey((key) => key + 1)

  if (view.name === 'new') {
    return <InvoiceBuilder mode="estimate" onCancel={() => setView({ name: 'list' })} onDone={(result) => { changed(); setView({ name: 'detail', id: result.estimate.id }) }} />
  }
  if (view.name === 'detail') return <EstimateDetail key={view.id} id={view.id} onBack={() => setView({ name: 'list' })} onChanged={changed} onMakeInvoice={onMakeInvoice} />

  return (
    <>
      <h1>Estimates</h1>
      <p className="muted">A saved quote. It does not change stock. When the customer agrees, turn it into an invoice.</p>
      <div className="row-actions"><button type="button" className="button" onClick={() => setView({ name: 'new' })}>New estimate</button></div>
      <section className="card">
        <h2>All estimates</h2>
        <div className="field">
          <label htmlFor="estimate-search">Search by number or customer</label>
          <input id="estimate-search" value={search} onChange={(event) => setSearch(event.target.value)} autoComplete="off" />
        </div>
        <Notice kind="error">{error}</Notice>
        {!estimates && !error && <p className="muted">Loading...</p>}
        {estimates && estimates.length === 0 && <p className="muted">No estimates yet.</p>}
        {estimates && estimates.length > 0 && (
          <table>
            <thead><tr><th>Number</th><th>Date</th><th>Customer</th><th>Status</th><th className="number-cell">Total</th><th /></tr></thead>
            <tbody>
              {estimates.map((estimate) => (
                <tr key={estimate.id}>
                  <td>{estimate.number}</td>
                  <td>{formatDate(estimate.date)}</td>
                  <td>{estimate.customerName || 'Walk-in'}</td>
                  <td><span className={`badge ${STATUS_CLASS[estimate.status]}`}>{estimate.status}</span></td>
                  <td className="number-cell">{money(estimate.totalPaise)}</td>
                  <td><button type="button" className="link-button" onClick={() => setView({ name: 'detail', id: estimate.id })} aria-label={`Open ${estimate.number}`}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  )
}

function EstimateDetail({ id, onBack, onChanged, onMakeInvoice }) {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stillShown = true
    apiRequest(`/api/estimates/${id}`)
      .then((answer) => { if (stillShown) { setData(answer); setLoadError('') } })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [id, reloadNumber])

  if (loadError) return <><button type="button" className="link-button" onClick={onBack}>Back to estimates</button><Notice kind="error">{loadError}</Notice></>
  if (!data) return <p className="muted">Loading...</p>
  const { estimate, lines } = data

  // The estimate becomes the starting point of an invoice: its lines are copied as custom lines
  // with the quoted rate and making charge, which the person can adjust before issuing.
  function makeInvoice() {
    onMakeInvoice({
      estimateId: estimate.id,
      estimateNumber: estimate.number,
      customer: estimate.customerId ? { id: estimate.customerId, name: estimate.customerName, mobile: estimate.customerMobile } : null,
      notes: estimate.notes || '',
      lines: lines.map((line) => ({
        key: newLineKey(),
        kind: 'custom',
        description: line.description,
        metalCode: line.metalCode,
        purity: line.purity,
        grossText: formatGrams(line.weightMg),
        stoneText: '',
        rateText: plainRupees(line.ratePerGramPaise),
        makingMethod: line.makingMethod,
        makingText: line.makingMethod === 'percentage' ? (line.makingRateValue / 100).toFixed(2) : plainRupees(line.makingRateValue),
      })),
    })
  }

  async function cancelEstimate(event) {
    event.preventDefault()
    setError('')
    if (!reason.trim()) return setError('Enter a reason.')
    setBusy(true)
    try {
      await apiRequest(`/api/estimates/${id}/cancel`, { method: 'POST', body: { reason: reason.trim() } })
      setCancelling(false)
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
      <button type="button" className="link-button" onClick={onBack}>Back to estimates</button>
      <section className="card">
        <h2>{estimate.number} <span className={`badge ${STATUS_CLASS[estimate.status]}`}>{estimate.status}</span></h2>
        <dl className="facts">
          <dt>Customer</dt><dd>{estimate.customerName || 'Walk-in (no customer)'}</dd>
          <dt>Date</dt><dd>{formatDate(estimate.date)}</dd>
          <dt>Made by</dt><dd>{estimate.createdBy || '-'}</dd>
          {estimate.notes && <><dt>Notes</dt><dd style={{ whiteSpace: 'pre-line' }}>{estimate.notes}</dd></>}
        </dl>
        {estimate.status === 'issued' && (
          <div className="row-actions">
            <button type="button" className="button" onClick={makeInvoice}>Make invoice</button>
            <button type="button" className="link-button" onClick={() => setCancelling(true)}>Cancel estimate</button>
          </div>
        )}
      </section>
      <Notice kind="error">{error}</Notice>
      {cancelling && (
        <form className="card" onSubmit={cancelEstimate}>
          <h2>Cancel this estimate</h2>
          <Field label="Reason" id="cancel-estimate-reason" value={reason} onChange={(event) => setReason(event.target.value)} autoComplete="off" />
          <div className="row-actions">
            <button type="submit" className="button" disabled={busy}>Cancel the estimate</button>
            <button type="button" className="link-button" onClick={() => setCancelling(false)}>Keep it</button>
          </div>
        </form>
      )}
      <section className="card">
        <h2>Lines</h2>
        <table>
          <thead><tr><th>#</th><th>Item</th><th>Metal</th><th className="number-cell">Net (g)</th><th className="number-cell">Rate per g</th><th className="number-cell">Metal value</th><th className="number-cell">Making</th><th className="number-cell">Total</th></tr></thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.lineNo}>
                <td>{line.lineNo}</td>
                <td>{line.description}</td>
                <td>{line.metal} {line.purity}</td>
                <td className="number-cell">{formatGrams(line.weightMg)}</td>
                <td className="number-cell">{money(line.ratePerGramPaise)}<div className="hint">dated {formatDate(line.rateDate)}</div></td>
                <td className="number-cell">{money(line.metalValuePaise)}</td>
                <td className="number-cell">{money(line.makingChargePaise)}<div className="hint">{makingText(line)}</div></td>
                <td className="number-cell">{money(line.lineTotalPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="facts">
          <dt>Items total</dt><dd>{money(estimate.itemsTotalPaise)}</dd>
          {estimate.discountPaise > 0 && <><dt>Discount</dt><dd>- {money(estimate.discountPaise)}</dd></>}
          <dt><strong>Estimate total</strong></dt><dd><strong>{money(estimate.totalPaise)}</strong></dd>
        </dl>
        <p className="hint">Tax is not included. This is a quote, not an invoice.</p>
      </section>
    </>
  )
}
