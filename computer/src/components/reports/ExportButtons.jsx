import { useState } from 'react'
import Notice from '../Notice'
import { downloadReport } from '../../api/download'

// "Excel" and "PDF" buttons for the report on the screen. The file is made by the shop computer
// from the same table as the screen, for the same dates.
export default function ExportButtons({ reportKey, query, disabled }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function save(format) {
    setBusy(format)
    setError('')
    try {
      await downloadReport(reportKey, format, query)
    } catch (problem) {
      setError(problem.message)
    } finally {
      setBusy('')
    }
  }

  return (
    <>
      <div className="actions no-print">
        <button type="button" className="button secondary" disabled={disabled || Boolean(busy)} onClick={() => save('xlsx')}>{busy === 'xlsx' ? 'Preparing...' : 'Download Excel'}</button>
        <button type="button" className="button secondary" disabled={disabled || Boolean(busy)} onClick={() => save('pdf')}>{busy === 'pdf' ? 'Preparing...' : 'Download PDF'}</button>
      </div>
      <Notice kind="error">{error}</Notice>
    </>
  )
}
