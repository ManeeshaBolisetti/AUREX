import { useEffect, useRef, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import AddLines from './AddLines'
import CustomerPicker from './CustomerPicker'
import { MAKING_LABELS, buildDiscount, buildLines } from './buildLines'
import { apiRequest } from '../../api/client'
import { formatDate, formatGrams, formatRupees, parseGramsToMg, parseOptionalRupees } from '../../money'
import { useRequestCode } from '../../useRequestCode'

const money = (paise) => `Rs. ${formatRupees(paise)}`

// One screen for making an invoice or an estimate. Every figure comes from the shop computer's
// own preview (the same calculation that is saved), so what is shown here is exactly what is
// issued. "mode" is 'invoice' or 'estimate'. "initial" can carry a customer, lines and the
// estimate an invoice is made from.
export default function InvoiceBuilder({ mode, initial = {}, onDone, onCancel }) {
  const isInvoice = mode === 'invoice'
  const [customer, setCustomer] = useState(initial.customer || null)
  const [lines, setLines] = useState(initial.lines || [])
  const [discountKind, setDiscountKind] = useState('none')
  const [discountText, setDiscountText] = useState('')
  const [otherText, setOtherText] = useState('')
  const [receivedText, setReceivedText] = useState('')
  const [advanceText, setAdvanceText] = useState(initial.advanceAvailablePaise ? formatRupees(initial.advanceAvailablePaise).replace(/,/g, '') : '')
  const [method, setMethod] = useState('cash')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState(initial.notes || '')
  const [exchangeOptions, setExchangeOptions] = useState({ customerId: '', list: [] })
  const [selectedGold, setSelectedGold] = useState([])
  const [previewResult, setPreviewResult] = useState({ key: '', data: null, error: '' })
  const [confirmKey, setConfirmKey] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const code = useRequestCode()

  // Old gold of this customer that can still be credited on the invoice.
  useEffect(() => {
    if (!isInvoice || !customer) return undefined
    let stillShown = true
    apiRequest(`/api/old-gold?customerId=${customer.id}&available=true&limit=50`)
      .then((answer) => { if (stillShown) setExchangeOptions({ customerId: customer.id, list: answer.exchanges }) })
      .catch(() => {})
    return () => { stillShown = false }
  }, [isInvoice, customer])
  const goldOptions = customer && exchangeOptions.customerId === customer.id ? exchangeOptions.list : []
  const chosenGold = goldOptions.filter((entry) => selectedGold.includes(entry.id))
  const credit = chosenGold.reduce((sum, entry) => sum + entry.finalValuePaise, 0)
  const changeCustomer = (next) => { setCustomer(next); setSelectedGold([]) }

  const built = buildLines(lines)
  const discount = buildDiscount(discountKind, discountText)
  const other = parseOptionalRupees(otherText)
  const received = parseOptionalRupees(receivedText)
  const advance = parseOptionalRupees(advanceText)
  const advanceAvailable = initial.advanceAvailablePaise || 0
  const inputError = (lines.length > 0 && built.error) || discount.error || (other === null && 'Enter the other charges in rupees (at most 2 decimals).') || (received === null && 'Enter the amount received in rupees (at most 2 decimals).')
    || (advance === null && 'Enter the advance to apply in rupees (at most 2 decimals).') || (advance > advanceAvailable && `The advance applied cannot be more than the advance held for the order (Rs. ${formatRupees(advanceAvailable)}).`) || ''

  // The pricing part of the request. Its text form changes whenever anything that matters changes.
  const pricing = lines.length > 0 && !inputError ? { lines: built.lines, discount: discount.discount, otherChargesPaise: isInvoice && other > 0 ? other : undefined, orderId: isInvoice ? initial.orderId : undefined } : null
  const pricingKey = pricing ? JSON.stringify(pricing) : ''

  // The shop computer works out the invoice. The answer is kept with the request it belongs to,
  // so an answer for older lines is never shown.
  useEffect(() => {
    if (!pricingKey) return undefined
    let stillShown = true
    const timer = setTimeout(() => {
      apiRequest('/api/invoices/preview', { method: 'POST', body: { ...JSON.parse(pricingKey), quote: !isInvoice } })
        .then((data) => { if (stillShown) setPreviewResult({ key: pricingKey, data, error: '' }) })
        .catch((problem) => { if (stillShown) setPreviewResult({ key: pricingKey, data: null, error: problem.message }) })
    }, 250)
    return () => { stillShown = false; clearTimeout(timer) }
  }, [pricingKey, isInvoice])
  const current = pricingKey && previewResult.key === pricingKey
  const preview = current ? previewResult.data : null
  const previewError = current ? previewResult.error : ''

  const requestKey = JSON.stringify([pricingKey, customer && customer.id, receivedText, advanceText, method, reference, notes, chosenGold.map((entry) => entry.id)])
  const lastRequestKey = useRef(requestKey)
  useEffect(() => {
    if (lastRequestKey.current !== requestKey) { lastRequestKey.current = requestKey; code.renew() }
  })
  // Asking "are you sure?" lapses as soon as anything on the screen changes.
  const confirming = confirmKey === requestKey

  const update = (index, field) => (event) => setLines((old) => old.map((line, at) => (at === index ? { ...line, [field]: event.target.value } : line)))
  // Makes a line with an agreed fixed price come to exactly that price, by setting the making charge.
  function matchPrice(index) {
    const priced = preview && preview.lines[index]
    if (!priced) return
    const making = lines[index].fixedPricePaise - priced.metalValuePaise
    if (making < 0) { setError('The metal is worth more than the agreed price. Enter a lower agreed rate, then match the price again.'); return }
    setError('')
    setLines((old) => old.map((line, at) => (at === index ? { ...line, makingMethod: 'fixed', makingText: formatRupees(making).replace(/,/g, '') } : line)))
  }
  const priceMismatch = preview ? lines.some((line, index) => line.fixedPricePaise && preview.lines[index] && preview.lines[index].lineTotalPaise !== line.fixedPricePaise) : false
  const total = preview ? preview.totals.totalPaise : 0
  const balance = total - credit - (advance || 0) - (received || 0)
  const creditTooBig = credit + (advance || 0) > total
  const ready = Boolean(preview) && (!isInvoice || customer) && !inputError && !creditTooBig && !priceMismatch

  async function submit() {
    setError('')
    setBusy(true)
    try {
      const body = isInvoice
        ? {
          idempotencyKey: code.current(),
          customerId: customer.id,
          estimateId: initial.estimateId,
          orderId: initial.orderId,
          advanceAppliedPaise: advance > 0 ? advance : undefined,
          exchangeIds: chosenGold.length > 0 ? chosenGold.map((entry) => entry.id) : undefined,
          ...pricing,
          receivedPaise: received > 0 ? received : undefined,
          paymentMethod: received > 0 ? method : undefined,
          paymentReference: received > 0 && reference.trim() ? reference.trim() : undefined,
          notes: notes.trim() || undefined,
        }
        : { idempotencyKey: code.current(), customerId: customer ? customer.id : undefined, lines: pricing.lines, discount: pricing.discount, notes: notes.trim() || undefined }
      const result = await apiRequest(isInvoice ? '/api/invoices' : '/api/estimates', { method: 'POST', body })
      code.renew()
      onDone(result)
    } catch (problem) {
      setConfirmKey(null)
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className="link-button" onClick={onCancel}>Back</button>
      <h1>{isInvoice ? 'New invoice' : 'New estimate'}</h1>
      <section className="card">
        <CustomerPicker value={customer} onChange={changeCustomer} required={isInvoice} />
        {initial.estimateNumber && <p className="hint">Made from estimate {initial.estimateNumber}. Replace the made-to-order lines with real stock pieces if you want stock to be updated.</p>}
        {initial.orderNumber && <p className="hint">For order {initial.orderNumber}. Enter or confirm the real weight of each finished item. An item with a fixed price must come to exactly that price.</p>}
      </section>

      <AddLines
        forSale={isInvoice}
        usedItemIds={lines.filter((line) => line.kind === 'item').map((line) => line.itemId)}
        onAdd={(line) => setLines((old) => [...old, line])}
      />

      <section className="card">
        <h2>Lines</h2>
        {lines.length === 0 && <p className="muted">No lines yet. Add a piece, metal by weight, or a custom line above.</p>}
        {lines.length > 0 && (
          <table>
            <thead>
              <tr><th>#</th><th>Item</th><th>Rate per gram (Rs.)</th><th>Making charge</th><th className="number-cell">Metal value</th><th className="number-cell">Making</th><th className="number-cell">Line total</th><th /></tr>
            </thead>
            <tbody>
              {lines.map((line, index) => {
                const priced = preview && preview.lines[index]
                return (
                  <tr key={line.key}>
                    <td>{index + 1}</td>
                    <td>
                      {line.kind === 'custom' ? line.description : line.label}
                      <div className="hint">
                        {line.kind === 'item' && `${line.detail} | ${formatGrams(line.netWeightMg)} g`}
                        {line.kind === 'pool' && <label>Weight (g) <input className="narrow" aria-label={`Weight for line ${index + 1}`} value={line.weightText} onChange={update(index, 'weightText')} inputMode="decimal" /></label>}
                        {line.kind === 'custom' && (line.orderItemId
                          ? <label>Real gross weight (g) <input className="narrow" aria-label={`Gross weight for line ${index + 1}`} value={line.grossText} onChange={update(index, 'grossText')} inputMode="decimal" /> {line.metalCode} {line.purity}, stone {line.stoneText || '0'} g</label>
                          : `${line.metalCode} ${line.purity} | gross ${line.grossText} g, stone ${line.stoneText || '0'} g${parseGramsToMg(line.grossText) !== null ? '' : ' (check the weight)'}`)}
                        {line.fixedPricePaise && (
                          <div>
                            Agreed fixed price: {money(line.fixedPricePaise)}{' '}
                            {preview && preview.lines[index] && preview.lines[index].lineTotalPaise !== line.fixedPricePaise && (
                              <>(line comes to {money(preview.lines[index].lineTotalPaise)}) <button type="button" className="link-button" onClick={() => matchPrice(index)}>Match the agreed price</button></>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                    <td>
                      <input className="narrow" aria-label={`Agreed rate for line ${index + 1}`} value={line.rateText} onChange={update(index, 'rateText')} inputMode="decimal" placeholder={priced ? formatRupees(priced.ratePerGramPaise) : 'saved rate'} />
                      {priced && <div className="hint">{priced.rateSource === 'saved' ? `Saved rate, dated ${formatDate(priced.rateDate)}` : 'Agreed rate'}</div>}
                    </td>
                    <td>
                      <select aria-label={`Making method for line ${index + 1}`} value={line.makingMethod} onChange={update(index, 'makingMethod')}>
                        {Object.entries(MAKING_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      <input className="narrow" aria-label={`Making charge for line ${index + 1}`} value={line.makingText} onChange={update(index, 'makingText')} inputMode="decimal" placeholder={line.makingMethod === 'percentage' ? '12' : '0.00'} />
                    </td>
                    <td className="number-cell">{priced ? money(priced.metalValuePaise) : '-'}</td>
                    <td className="number-cell">{priced ? money(priced.makingChargePaise) : '-'}</td>
                    <td className="number-cell">{priced ? money(priced.lineTotalPaise) : '-'}</td>
                    <td><button type="button" className="link-button" onClick={() => setLines((old) => old.filter((_, at) => at !== index))} aria-label={`Remove line ${index + 1}`}>Remove</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        <Notice kind="error">{inputError || previewError}</Notice>
      </section>

      {isInvoice && goldOptions.length > 0 && (
        <section className="card">
          <h2>Old gold credit</h2>
          <p className="muted">Tick old gold of this customer to take its value off this invoice.</p>
          {goldOptions.map((entry) => (
            <p key={entry.id} className="picked">
              <label>
                <input
                  type="checkbox"
                  checked={selectedGold.includes(entry.id)}
                  onChange={(event) => setSelectedGold((old) => (event.target.checked ? [...old, entry.id] : old.filter((id) => id !== entry.id)))}
                />
                {' '}{entry.kind === 'advance_credit' ? 'Credit kept' : 'Exchange'}: {entry.metal} {entry.effectivePurity}, {formatGrams(entry.netWeightMg)} g, worth {money(entry.finalValuePaise)} ({formatDate(entry.date)})
              </label>
            </p>
          ))}
          {creditTooBig && <Notice kind="error">{`The old gold credit (${money(credit)}) is more than the invoice total. Add more items or untick some old gold.`}</Notice>}
        </section>
      )}

      <section className="card">
        <h2>Totals</h2>
        <div className="fields-row fields-row-4">
          <div className="field">
            <label htmlFor="discount-kind">Discount</label>
            <select id="discount-kind" value={discountKind} onChange={(event) => setDiscountKind(event.target.value)}>
              <option value="none">No discount</option>
              <option value="amount">Amount (Rs.)</option>
              <option value="percent">Percentage (%)</option>
            </select>
          </div>
          {discountKind !== 'none' && <Field label={discountKind === 'amount' ? 'Discount amount (Rs.)' : 'Discount (%)'} id="discount-value" value={discountText} onChange={(event) => setDiscountText(event.target.value)} inputMode="decimal" autoComplete="off" />}
          {isInvoice && <Field label="Other charges (Rs.)" id="other-charges" value={otherText} onChange={(event) => setOtherText(event.target.value)} inputMode="decimal" autoComplete="off" hint="Optional, for example packaging." />}
        </div>
        {preview && (
          <dl className="facts" aria-label="Invoice totals">
            <dt>Items total</dt><dd>{money(preview.totals.itemsTotalPaise)}</dd>
            {preview.totals.discountPaise > 0 && <><dt>Discount</dt><dd>- {money(preview.totals.discountPaise)}</dd></>}
            {preview.totals.otherChargesPaise > 0 && <><dt>Other charges</dt><dd>{money(preview.totals.otherChargesPaise)}</dd></>}
            <dt><strong>{isInvoice ? 'Invoice total' : 'Estimate total'}</strong></dt><dd><strong>{money(total)}</strong></dd>
            {credit > 0 && <><dt>Old gold credit</dt><dd>- {money(credit)}</dd><dt>Due after old gold</dt><dd>{money(Math.max(0, total - credit))}</dd></>}
            {advance > 0 && <><dt>Advance applied</dt><dd>- {money(advance)}</dd></>}
            <dt>Tax</dt><dd>Not included (rules not agreed yet)</dd>
          </dl>
        )}
      </section>

      {isInvoice && (
        <section className="card">
          <h2>Payment</h2>
          <div className="fields-row fields-row-4">
            {initial.orderId && <Field label="Advance applied (Rs.)" id="advance-applied" value={advanceText} onChange={(event) => setAdvanceText(event.target.value)} inputMode="decimal" autoComplete="off" hint={`Advance held for the order: Rs. ${formatRupees(advanceAvailable)}.`} />}
            <Field label="Amount received now (Rs.)" id="received" value={receivedText} onChange={(event) => setReceivedText(event.target.value)} inputMode="decimal" autoComplete="off" hint="Leave empty if nothing is paid yet." />
            <div className="field">
              <label htmlFor="payment-method">Paid by</label>
              <select id="payment-method" value={method} onChange={(event) => setMethod(event.target.value)}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank transfer</option>
                <option value="other">Other</option>
              </select>
            </div>
            <Field label="Reference (optional)" id="payment-reference" value={reference} onChange={(event) => setReference(event.target.value)} autoComplete="off" />
          </div>
          {preview && <p><strong>Balance after this payment: {money(balance)}</strong></p>}
        </section>
      )}

      <section className="card">
        <Field label="Notes (optional)" id="document-notes" value={notes} onChange={(event) => setNotes(event.target.value)} autoComplete="off" />
        <Notice kind="error">{error}</Notice>
        {!confirming && (
          <div className="row-actions">
            <button type="button" className="button" disabled={!ready || busy} onClick={() => setConfirmKey(requestKey)}>{isInvoice ? 'Issue invoice' : 'Save estimate'}</button>
            {!ready && <span className="hint">{isInvoice && !customer ? 'Choose a customer and add at least one line.' : 'Add at least one correct line.'}</span>}
          </div>
        )}
        {confirming && (
          <Notice kind="info">
            {isInvoice
              ? `Issue invoice for ${money(total)} to ${customer.name}? Stock is updated and the number cannot be reused.`
              : `Save this estimate for ${money(total)}? Stock is not changed.`}
            {' '}
            <button type="button" className="button" disabled={busy} onClick={submit}>{busy ? 'Saving...' : isInvoice ? 'Yes, issue it' : 'Yes, save it'}</button>
            {' '}
            <button type="button" className="link-button" onClick={() => setConfirmKey(null)}>Go back</button>
          </Notice>
        )}
      </section>
    </>
  )
}
