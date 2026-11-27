// A short message. "kind" is 'error', 'success' or 'info'.
export default function Notice({ kind = 'info', children }) {
  if (!children) return null
  return (
    <p className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      {children}
    </p>
  )
}
