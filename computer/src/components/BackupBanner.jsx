import { useEffect, useState } from 'react'
import { apiRequest } from '../api/client'

const CHECK_EVERY_MS = 5 * 60 * 1000

// A strip at the top of every page that appears only when the backups need attention (no recent
// backup, a failed check, or a backup that did not reach the external drive). It asks the
// backend, so it can never show something the saved backup history does not say.
export default function BackupBanner({ onOpen }) {
  const [alerts, setAlerts] = useState([])

  useEffect(() => {
    let stillShown = true
    const load = () => apiRequest('/api/backups')
      .then((answer) => { if (stillShown) setAlerts(answer.alerts.filter((alert) => alert.level === 'error')) })
      .catch(() => { if (stillShown) setAlerts([]) })
    load()
    const timer = setInterval(load, CHECK_EVERY_MS)
    return () => { stillShown = false; clearInterval(timer) }
  }, [])

  if (alerts.length === 0) return null
  return (
    <div className="backup-banner" role="alert">
      <strong>Backup problem</strong>
      <ul>{alerts.map((alert) => <li key={alert.code}>{alert.message}</li>)}</ul>
      <button type="button" className="link-button" onClick={onOpen}>Open Backups</button>
    </div>
  )
}
