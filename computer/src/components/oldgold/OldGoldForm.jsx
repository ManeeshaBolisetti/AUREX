import { useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import CustomerPicker from '../billing/CustomerPicker'
import { KIND_NAMES, buildDeduction } from './describe'
import { apiRequest } from '../../api/client'
import { formatDate, formatRupees, parseGramsToMg, parseRupeesToPaise } from '../../money'
import { useRequestCode } from '../../useRequestCode'

const EMPTY = { kind: 'exchange', choice: 'GOLD|22K', gross: '', stone: '', rate: '', deductionKind: 'none', deduction: '', method: 'cash', notes: '' }

// Records old gold received from a customer. The shop computer works out the value (net weight x
// rate, less the deduction); the saved rate for the purity is shown so it can be checked.
export default function OldGoldForm({ onSaved }) {
  const [customer, setCustomer] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [purities, setPurities] = useState([])
  const [rates, setRates] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const code = useRequestCode()

  useEffect(() => {
    let stillShown = true
    Promise.all([apiRequest('/api/rates/purities'), apiRequest('/api/rates/latest')])
      .then(([purityAnswer, rateAnswer]) => { if (stillShown) { setPurities(purityAnswer.purities); setRates(rateAnswer.rates) } })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [])

  const update = (field) => (event) => {
    code.renew()
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  const [metalCode, purity] = form.choice.split('|')
  const saved = rates.find((rate) => rate.metalCode === metalCode && rate.purity === purity)
  const choices = purities.length ? purities : [{ metalCode: 'GOLD', metalName: 'Gold', purity: '22K' }]

  async function save(event) {
    event.preventDefault()
    setError('')
    if (!customer) return setError('Choose the customer.')
    const gross = parseGramsToMg(form.gross)
    const stone = form.stone.trim() === '' ? 0 : parseGramsToMg(form.stone)
    if (gross === null || gross < 1 || stone === null) return setError('Enter the weights in grams (at most 3 decimals).')
    if (gross - stone < 1) return setError('The net weight must be more than zero (gross weight minus stone weight).')
    const rate = form.rate.trim() === '' ? undefined : parseRupeesToPaise(form.rate)
    if (rate === null || rate === 0) return setError('Enter the rate in rupees per gram (at most 2 decimals), or leave it empty to use the saved rate.')
    const deduction = buildDeduction(form.deductionKind, form.deduction)
    if (deduction.error) return setError(deduction.error)
    if (!saved && rate === undefined) return setError(`No rate is saved for ${metalCode} ${purity}. Enter the rate.`)

    setBusy(true)
    try {
      const result = await apiRequest('/api/old-gold', {
        method: 'POST',
        body: {
          idempotencyKey: code.current(),
          customerId: customer.id,
          kind: form.kind,
          metalCode,
          purity,
          grossWeightMg: gross,
          stoneWeightMg: stone,
          ratePerGramPaise: rate,
          deduction: deduction.deduction,
          paymentMethod: form.kind === 'cash_purchase' ? form.method : undefined,
          notes: form.notes.trim() || undefined,
        },
      })
      code.renew()
      setForm(EMPTY)
      setCustomer(null)
      onSaved(result.exchange)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>Record old gold</h2>
      <CustomerPicker value={customer} onChange={setCustomer} required />
      <div className="fields-row fields-row-4">
        <div className="field">
          <label htmlFor="old-kind">What happens to it</label>
          <select id="old-kind" value={form.kind} onChange={update('kind')}>
            {Object.entries(KIND_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="old-metal">Metal and stated purity</label>
          <select id="old-metal" value={form.choice} onChange={update('choice')}>
            {choices.map((item) => <option key={`${item.metalCode}|${item.purity}`} value={`${item.metalCode}|${item.purity}`}>{item.metalName} {item.purity}</option>)}
          </select>
        </div>
        <Field label="Gross weight (g)" id="old-gross" value={form.gross} onChange={update('gross')} inputMode="decimal" autoComplete="off" required />
        <Field label="Stone weight (g)" id="old-stone" value={form.stone} onChange={update('stone')} inputMode="decimal" autoComplete="off" />
        <Field label="Rate per gram (Rs.)" id="old-rate" value={form.rate} onChange={update('rate')} inputMode="decimal" autoComplete="off" placeholder={saved ? formatRupees(saved.ratePerGramPaise).replace(/,/g, '') : ''} hint={saved ? `Saved rate: Rs. ${formatRupees(saved.ratePerGramPaise)}, dated ${formatDate(saved.effectiveDate)}. Leave empty to use it.` : 'No saved rate for this purity: enter one.'} />
        <div className="field">
          <label htmlFor="old-deduction-kind">Deduction (melting loss, charges)</label>
          <select id="old-deduction-kind" value={form.deductionKind} onChange={update('deductionKind')}>
            <option value="none">No deduction</option>
            <option value="amount">Amount (Rs.)</option>
            <option value="percent">Percentage (%)</option>
          </select>
        </div>
        {form.deductionKind !== 'none' && <Field label={form.deductionKind === 'amount' ? 'Deduction amount (Rs.)' : 'Deduction (%)'} id="old-deduction" value={form.deduction} onChange={update('deduction')} inputMode="decimal" autoComplete="off" />}
        {form.kind === 'cash_purchase' && (
          <div className="field">
            <label htmlFor="old-method">Customer paid by</label>
            <select id="old-method" value={form.method} onChange={update('method')}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="other">Other</option>
            </select>
          </div>
        )}
        <Field label="Notes (optional)" id="old-notes" value={form.notes} onChange={update('notes')} autoComplete="off" />
      </div>
      <p className="hint">
        {form.kind === 'cash_purchase' && 'The customer is paid the final value now (a payment out is recorded). Test the gold before buying it.'}
        {form.kind === 'exchange' && 'Its final value is credited on the customer\'s next invoice (choose it when making the invoice). You can test it first.'}
        {form.kind === 'advance_credit' && 'Its final value is kept as credit for a later purchase. You can test it first.'}
      </p>
      <Notice kind="error">{error}</Notice>
      <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Save old gold'}</button>
    </form>
  )
}
