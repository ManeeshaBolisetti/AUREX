import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { KIND_NAMES, STATUS_CLASS, buildDeduction } from './describe'
import { apiRequest } from '../../api/client'
import { formatDate, formatGrams, formatRupees, parseRupeesToPaise } from '../../money'

const LEDGER_NAMES = { received: 'Received', test_adjustment: 'Tested', processed_to_stock: 'Moved into stock', sold_to_refiner: 'Sold to a refiner', adjustment: 'Cancelled' }
const money = (paise) => `Rs. ${formatRupees(paise)}`

// One old gold record: its value, test result, ledger, and what can still be done with it.
export default function OldGoldDetail({ id, onBack, onChanged }) {
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const [purities, setPurities] = useState([])
  const [pools, setPools] = useState([])
  const [action, setAction] = useState(null)
  const [form, setForm] = useState({})
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stillShown = true
    Promise.all([apiRequest(`/api/old-gold/${id}`), apiRequest('/api/rates/purities'), apiRequest('/api/stock/pools')])
      .then(([detail, purityAnswer, poolAnswer]) => {
        if (!stillShown) return
        setData(detail)
        setPurities(purityAnswer.purities)
        setPools(poolAnswer.pools)
        setLoadError('')
      })
      .catch((problem) => { if (stillShown) setLoadError(problem.message) })
    return () => { stillShown = false }
  }, [id, reloadNumber])

  if (loadError) return <><button type="button" className="link-button" onClick={onBack}>Back to old gold</button><Notice kind="error">{loadError}</Notice></>
  if (!data) return <p className="muted">Loading...</p>
  const { exchange, ledger } = data
  const open = exchange.status === 'received' || exchange.status === 'tested'
  const used = Boolean(exchange.invoiceId)
  const sameMetal = purities.filter((entry) => entry.metalCode === exchange.metalCode)
  const matchingPools = pools.filter((pool) => pool.metalCode === exchange.metalCode && pool.purity === exchange.effectivePurity)

  const update = (field) => (event) => setForm((old) => ({ ...old, [field]: event.target.value }))
  function start(kind) {
    setError('')
    setMessage('')
    setAction(kind)
    if (kind === 'test') setForm({ testedPurity: exchange.effectivePurity, rate: '', deductionKind: 'none', deduction: '', notes: '' })
    else if (kind === 'process') setForm({ destination: matchingPools.length ? 'stock' : 'refiner', poolId: matchingPools[0] ? matchingPools[0].id : '', notes: '' })
    else setForm({ reason: '' })
  }

  async function submit(event) {
    event.preventDefault()
    setError('')
    let path
    let body = { expectedVersion: exchange.version }
    if (action === 'test') {
      const rate = form.rate.trim() === '' ? undefined : parseRupeesToPaise(form.rate)
      if (rate === null || rate === 0) return setError('Enter the rate in rupees per gram (at most 2 decimals), or leave it empty to use the saved rate.')
      const deduction = buildDeduction(form.deductionKind, form.deduction)
      if (deduction.error) return setError(deduction.error)
      path = 'test'
      body = { ...body, testedPurity: form.testedPurity, ratePerGramPaise: rate, deduction: deduction.deduction, notes: form.notes.trim() || undefined }
    } else if (action === 'process') {
      if (form.destination === 'stock' && !form.poolId) return setError('Choose the stock pool.')
      if (form.destination === 'refiner' && !form.notes.trim()) return setError('Write down who it was sold to and for how much.')
      path = 'process'
      body = { ...body, destination: form.destination, poolId: form.destination === 'stock' ? form.poolId : undefined, notes: form.notes.trim() || undefined }
    } else {
      if (!form.reason.trim()) return setError('Enter a reason.')
      path = 'cancel'
      body = { ...body, reason: form.reason.trim() }
    }

    setBusy(true)
    try {
      await apiRequest(`/api/old-gold/${id}/${path}`, { method: 'POST', body })
      setAction(null)
      setMessage({ test: 'The test result was saved.', process: 'The gold was processed.', cancel: 'The record was cancelled.' }[path])
      setReloadNumber((number) => number + 1)
      onChanged()
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 409) setReloadNumber((number) => number + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="link-button" onClick={onBack}>Back to old gold</button>
      <section className="card">
        <h2>{exchange.customerName}: {exchange.metal} {exchange.effectivePurity} <span className={`badge ${STATUS_CLASS[exchange.status]}`}>{exchange.status}</span></h2>
        <dl className="facts">
          <dt>What happens to it</dt><dd>{KIND_NAMES[exchange.kind]}</dd>
          <dt>Received on</dt><dd>{formatDate(exchange.date)} (by {exchange.createdBy || '-'})</dd>
          <dt>Stated purity</dt><dd>{exchange.purity}{exchange.testedPurity ? `, tested as ${exchange.testedPurity}` : ''}</dd>
          <dt>Weight</dt><dd>gross {formatGrams(exchange.grossWeightMg)} g, stone {formatGrams(exchange.stoneWeightMg)} g, <strong>net {formatGrams(exchange.netWeightMg)} g</strong></dd>
          <dt>Rate used</dt><dd>{money(exchange.ratePerGramPaise)} per gram</dd>
          <dt>Value</dt><dd>{money(exchange.valuationPaise)}</dd>
          <dt>Deduction</dt><dd>- {money(exchange.deductionPaise)}</dd>
          <dt><strong>Final value</strong></dt><dd><strong>{money(exchange.finalValuePaise)}</strong></dd>
          {exchange.invoiceNumber && <><dt>Credited on invoice</dt><dd>{exchange.invoiceNumber}</dd></>}
          {exchange.notes && <><dt>Notes</dt><dd style={{ whiteSpace: 'pre-line' }}>{exchange.notes}</dd></>}
        </dl>
        {open && (
          <div className="row-actions">
            {exchange.kind !== 'cash_purchase' && !used && <button type="button" className="link-button" onClick={() => start('test')}>Record the test result</button>}
            <button type="button" className="link-button" onClick={() => start('process')}>Process (melt, move to stock, or sell)</button>
            {!used && <button type="button" className="link-button" onClick={() => start('cancel')}>Cancel this record</button>}
          </div>
        )}
        {open && used && <p className="hint">This gold is credited on an invoice, so its value can no longer change. Cancel the invoice first to change or cancel it.</p>}
      </section>

      <Notice kind="success">{message}</Notice>
      {!action && <Notice kind="error">{error}</Notice>}

      {action && (
        <form className="card" onSubmit={submit}>
          <h2>{{ test: 'Record the test result', process: 'Process the gold', cancel: 'Cancel this record' }[action]}</h2>
          {action === 'test' && (
            <div className="fields-row fields-row-4">
              <div className="field">
                <label htmlFor="test-purity">Tested purity</label>
                <select id="test-purity" value={form.testedPurity} onChange={update('testedPurity')}>
                  {sameMetal.map((entry) => <option key={entry.purity} value={entry.purity}>{entry.purity}</option>)}
                </select>
              </div>
              <Field label="Rate per gram (Rs.)" id="test-rate" value={form.rate} onChange={update('rate')} inputMode="decimal" autoComplete="off" hint="Leave empty to use the saved rate for the tested purity." />
              <div className="field">
                <label htmlFor="test-deduction-kind">Deduction</label>
                <select id="test-deduction-kind" value={form.deductionKind} onChange={update('deductionKind')}>
                  <option value="none">Keep the same (Rs. {formatRupees(exchange.deductionPaise)})</option>
                  <option value="amount">New amount (Rs.)</option>
                  <option value="percent">New percentage (%)</option>
                </select>
              </div>
              {form.deductionKind !== 'none' && <Field label={form.deductionKind === 'amount' ? 'Deduction amount (Rs.)' : 'Deduction (%)'} id="test-deduction" value={form.deduction} onChange={update('deduction')} inputMode="decimal" autoComplete="off" />}
              <Field label="Notes (optional)" id="test-notes" value={form.notes} onChange={update('notes')} autoComplete="off" />
            </div>
          )}
          {action === 'process' && (
            <>
              <div className="fields-row">
                <div className="field">
                  <label htmlFor="process-destination">Where does it go</label>
                  <select id="process-destination" value={form.destination} onChange={update('destination')}>
                    <option value="stock">Into a stock pool (melted into stock)</option>
                    <option value="refiner">Sold to a refiner</option>
                  </select>
                </div>
                {form.destination === 'stock' && (
                  <div className="field">
                    <label htmlFor="process-pool">Stock pool</label>
                    <select id="process-pool" value={form.poolId} onChange={update('poolId')}>
                      {matchingPools.map((pool) => <option key={pool.id} value={pool.id}>{pool.name}</option>)}
                    </select>
                  </div>
                )}
                <Field label={form.destination === 'refiner' ? 'Sold to, and for how much' : 'Notes (optional)'} id="process-notes" value={form.notes} onChange={update('notes')} autoComplete="off" />
              </div>
              {form.destination === 'stock' && matchingPools.length === 0 && <p className="hint">There is no stock pool for {exchange.metal} {exchange.effectivePurity}. Create one on the Stock page (kind: Old metal), or choose Sold to a refiner.</p>}
              <p className="hint">The gold leaves the old gold ledger. In a stock pool its cost is what was paid or credited for it ({money(exchange.finalValuePaise)}).</p>
            </>
          )}
          {action === 'cancel' && <Field label="Reason" id="cancel-old-gold-reason" value={form.reason} onChange={update('reason')} autoComplete="off" hint={exchange.kind === 'cash_purchase' ? 'The cash paid to the customer is taken back with a reversal.' : undefined} />}
          <Notice kind="error">{error}</Notice>
          <div className="row-actions">
            <button type="submit" className="button" disabled={busy || (action === 'process' && form.destination === 'stock' && matchingPools.length === 0)}>{busy ? 'Saving...' : 'Save'}</button>
            <button type="button" className="link-button" onClick={() => setAction(null)}>Cancel</button>
          </div>
        </form>
      )}

      <section className="card">
        <h2>Old gold ledger</h2>
        <table>
          <thead><tr><th>When</th><th>Entry</th><th className="number-cell">Weight (g)</th><th>Notes</th><th>By</th></tr></thead>
          <tbody>
            {ledger.map((entry) => (
              <tr key={entry.id}>
                <td>{new Date(entry.createdAt).toLocaleString()}</td>
                <td>{LEDGER_NAMES[entry.type]}{entry.poolName ? ` (${entry.poolName})` : ''}</td>
                <td className="number-cell">{entry.weightChangeMg > 0 ? '+' : ''}{formatGrams(entry.weightChangeMg)}</td>
                <td>{entry.notes || ''}</td>
                <td>{entry.createdBy || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  )
}
