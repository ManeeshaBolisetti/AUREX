import { useState } from 'react'
import Field from '../Field'
import Notice from '../Notice'
import { apiRequest } from '../../api/client'
import { useRequestCode } from '../../useRequestCode'

const EMPTY = { name: '', mobile: '', address: '', notes: '' }

// Adds a customer. If the mobile number already belongs to someone, the shop computer says so
// and the person decides: change the number, or "Save anyway" (for example family members who
// share one phone).
export default function AddCustomerForm({ onCreated }) {
  const [form, setForm] = useState(EMPTY)
  const [error, setError] = useState('')
  const [duplicate, setDuplicate] = useState('')
  const [busy, setBusy] = useState(false)
  const code = useRequestCode()

  const update = (field) => (event) => {
    code.renew()
    setDuplicate('')
    setForm((old) => ({ ...old, [field]: event.target.value }))
  }

  async function save(allowDuplicateMobile) {
    setError('')
    setBusy(true)
    try {
      const result = await apiRequest('/api/customers', {
        method: 'POST',
        body: {
          idempotencyKey: code.current(),
          name: form.name,
          mobile: form.mobile.trim() || undefined,
          address: form.address.trim() || undefined,
          notes: form.notes.trim() || undefined,
          ...(allowDuplicateMobile ? { allowDuplicateMobile: true } : {}),
        },
      })
      code.renew()
      setDuplicate('')
      setForm(EMPTY)
      onCreated(result.customer)
    } catch (problem) {
      if (problem.code === 'DUPLICATE_MOBILE') setDuplicate(problem.message)
      else setError(problem.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card" onSubmit={(event) => { event.preventDefault(); save(false) }}>
      <h2>Add a customer</h2>
      <div className="fields-row fields-row-4">
        <Field label="Name" id="customer-name" value={form.name} onChange={update('name')} autoComplete="off" required />
        <Field label="Mobile number" id="customer-mobile" value={form.mobile} onChange={update('mobile')} inputMode="tel" placeholder="98765 43210" autoComplete="off" />
        <Field label="Address (optional)" id="customer-address" value={form.address} onChange={update('address')} autoComplete="off" />
        <Field label="Notes (optional)" id="customer-notes" value={form.notes} onChange={update('notes')} autoComplete="off" />
      </div>
      <Notice kind="error">{error}</Notice>
      {duplicate && (
        <Notice kind="info">
          {duplicate} Change the number, or{' '}
          <button type="button" className="link-button" onClick={() => save(true)} disabled={busy}>Save anyway</button>.
        </Notice>
      )}
      <button type="submit" className="button" disabled={busy}>{busy ? 'Saving...' : 'Save customer'}</button>
    </form>
  )
}
