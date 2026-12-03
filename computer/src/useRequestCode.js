import { useRef } from 'react'

// A code made once when a person starts a change. If the same request is sent again (a double
// click, a bad connection) the shop computer saves it only once. Call renew() when the form
// changes, because a changed form is a different request.
export function useRequestCode() {
  const code = useRef(crypto.randomUUID())
  return { current: () => code.current, renew: () => { code.current = crypto.randomUUID() } }
}
