import { useCallback, useEffect, useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { formatDate, formatRupees, parseRupeesToPaise, todayText } from '../../money'
import { useRequestCode } from '../../useRequestCode'

const EMPTY = { date: '', categoryId: '', description: '', amount: '', method: 'cash', notes: '' }
const METHOD_NAMES = { cash: 'Cash', upi: 'UPI', bank_transfer: 'Bank transfer', other: 'Other' }

// Shop expenses: add one, see the latest, and cancel a wrong one (it stays in the list, marked
// cancelled, and is left out of every total). Nothing is ever deleted.
export default function ExpensesPanel({ onChanged }) {
  const [categories, setCategories] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [newCategory, setNewCategory] = useState('')
  const [showCancelled, setShowCancelled] = useState(false)
  const [list, setList] = useState(null)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [cancelling, setCancelling] = useState(null)
  const [reason, setReason] = useState('')
  const [reloadNumber, setReloadNumber] = useState(0)
  const code = useRequestCode()
  const reload = useCallback(() => setReloadNumber((number) => number + 1), [])

  useEffect(() => {
    let stillShown = true
    Promise.all([
      apiRequest('/api/expenses/categories'),
      apiRequest(`/api/expenses?limit=100${showCancelled ? '&includeCancelled=true' : ''}`),
    ])
      .then(([categoryAnswer, expenseAnswer]) => {
        if (!stillShown) return
        setCategories(categoryAnswer.categories)
        setList(expenseAnswer)
      })
      .catch((problem) => { if (stillShown) setError(problem.message) })
    return () => { stillShown = false }
  }, [showCancelled, reloadNumber])

  const update = (field) => (event) => {
    code.renew()
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  async function save(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!form.categoryId) return setError('Choose the category.')
    if (!form.description.trim()) return setError('Enter what the money was spent on.')
    const paise = parseRupeesToPaise(form.amount)
    if (paise === null || paise < 1) return setError('Enter the amount in rupees, more than zero, with at most 2 decimals.')
    setBusy(true)
    try {
      await apiRequest('/api/expenses', {
        method: 'POST',
        body: {
          idempotencyKey: code.current(),
          date: form.date || undefined,
          categoryId: form.categoryId,
          description: form.description.trim(),
          amountPaise: paise,
          method: form.method,
          notes: form.notes.trim() || undefined,
        },
      })
      code.renew()
      setForm(EMPTY)
      setMessage('The expense was saved.')
      reload()
      onChanged()
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  async function addCategory(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!newCategory.trim()) return setError('Enter the category name.')
    try {
      await apiRequest('/api/expenses/categories', { method: 'POST', body: { name: newCategory.trim() } })
      setNewCategory('')
      setMessage('The category was added.')
      reload()
    } catch (problem) {
      setError(problem.message)
    }
  }

  async function cancelExpense(event) {
    event.preventDefault()
    setError('')
    setMessage('')
    if (!reason.trim()) return setError('Enter a reason for cancelling the expense.')
    setBusy(true)
    try {
      await apiRequest(`/api/expenses/${cancelling.id}/cancel`, { method: 'POST', body: { expectedVersion: cancelling.version, reason: reason.trim() } })
      setCancelling(null)
      setReason('')
      setMessage('The expense was cancelled.')
      reload()
      onChanged()
    } catch (problem) {
      setError(problem.message)
      if (problem.status === 409) reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <form className="card" onSubmit={save}>
        <h2>Add an expense</h2>
        <div className="fields-row">
          <div className="field">
            <label htmlFor="expense-category">Category</label>
            <select id="expense-category" value={form.categoryId} onChange={update('categoryId')}>
              <option value="">Choose...</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
            </select>
          </div>
          <Field label="What was it for?" id="expense-description" value={form.description} onChange={update('description')} autoComplete="off" />
          <Field label="Amount (Rs.)" id="expense-amount" value={form.amount} onChange={update('amount')} inputMode="decimal" autoComplete="off" />
        </div>
        <div className="fields-row">
          <div className="field">
            <label htmlFor="expense-method">Paid by</label>
            <select id="expense-method" value={form.method} onChange={update('method')}>
              {Object.entries(METHOD_NAMES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </div>
          <Field label="Date (optional)" id="expense-date" type="date" value={form.date} max={todayText()} onChange={update('date')} hint="Leave empty for today." />
          <Field label="Notes (optional)" id="expense-notes" value={form.notes} onChange={update('notes')} autoComplete="off" />
        </div>
        <div className="row-actions">
          <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Save expense'}</button>
        </div>
      </form>

      <Notice kind="success">{message}</Notice>
      <Notice kind="error">{error}</Notice>

      <form className="card" onSubmit={addCategory}>
        <h2>Add a category</h2>
        <div className="row-actions">
          <input aria-label="New category name" value={newCategory} onChange={(event) => setNewCategory(event.target.value)} autoComplete="off" />
          <button type="submit" className="button">Add category</button>
        </div>
      </form>

      {cancelling && (
        <form className="card" onSubmit={cancelExpense}>
          <h2>Cancel an expense</h2>
          <p className="muted">{cancelling.description} (Rs. {formatRupees(cancelling.amountPaise)}). The row stays in the list, marked cancelled, and is left out of every total.</p>
          <Field label="Reason" id="expense-cancel-reason" value={reason} onChange={(event) => setReason(event.target.value)} autoComplete="off" />
          <div className="row-actions">
            <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Cancel the expense'}</button>
            <button type="button" className="link-button" onClick={() => setCancelling(null)}>Keep it</button>
          </div>
        </form>
      )}

      <section className="card">
        <h2>Latest expenses</h2>
        <label className="check-row"><input type="checkbox" checked={showCancelled} onChange={(event) => setShowCancelled(event.target.checked)} /> Show cancelled expenses</label>
        {!list && !error && <p className="muted">Loading...</p>}
        {list && list.expenses.length === 0 && <p className="muted">No expenses yet.</p>}
        {list && list.expenses.length > 0 && (
          <table>
            <thead><tr><th>Date</th><th>Category</th><th>What for</th><th>Paid by</th><th>By</th><th className="number-cell">Amount</th><th /></tr></thead>
            <tbody>
              {list.expenses.map((expense) => (
                <tr key={expense.id}>
                  <td>{formatDate(expense.date)}</td>
                  <td>{expense.category}</td>
                  <td>{expense.description}{expense.status === 'cancelled' && <span className="badge badge-failed">Cancelled</span>}</td>
                  <td>{METHOD_NAMES[expense.method]}</td>
                  <td>{expense.createdBy || '-'}</td>
                  <td className="number-cell">Rs. {formatRupees(expense.amountPaise)}</td>
                  <td>
                    {expense.status === 'active' && (
                      <button type="button" className="link-button" onClick={() => { setCancelling(expense); setReason(''); setError(''); setMessage('') }} aria-label={`Cancel expense ${expense.description}`}>Cancel</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {list && <p className="hint">Total of these expenses: Rs. {formatRupees(list.totalPaise)} (cancelled ones are not counted).</p>}
      </section>
    </>
  )
}
