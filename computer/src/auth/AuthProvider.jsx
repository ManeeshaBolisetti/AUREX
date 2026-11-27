import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiRequest, setSessionEndedHandler, storage } from '../api/client'
import { AuthContext } from './useAuth'

const SIGNED_OUT = { status: 'signedOut', user: null, computerApproved: false, computerName: null, notice: '' }

// If a session was saved in this browser, the page starts by checking it with the backend.
function startingState() {
  return storage.getToken() ? { ...SIGNED_OUT, status: 'loading' } : SIGNED_OUT
}

// Keeps track of who is signed in and whether this computer is approved, for every page.
// status is one of: 'loading', 'signedOut', 'signedIn', 'unreachable'.
export function AuthProvider({ children }) {
  const [state, setState] = useState(startingState)

  const signedOut = useCallback((notice = '') => {
    storage.clearToken()
    setState({ ...SIGNED_OUT, notice })
  }, [])

  // Asks the backend who the saved session belongs to. It only fetches; it does not change the screen.
  const checkSession = useCallback(async () => {
    try {
      return { me: await apiRequest('/api/auth/me') }
    } catch (error) {
      return { error }
    }
  }, [])

  // Shows the result of checkSession.
  const applySession = useCallback((result) => {
    if (result.me) {
      const { me } = result
      setState({ status: 'signedIn', user: me.user, computerApproved: me.computerApproved, computerName: me.computerName, notice: '' })
    } else if (result.error.code === 'NETWORK') {
      setState((old) => ({ ...old, status: 'unreachable' }))
    } else if (result.error.status === 401) {
      signedOut('Your session ended. Please sign in again.')
    } else {
      signedOut()
    }
  }, [signedOut])

  const loadMe = useCallback(async () => applySession(await checkSession()), [applySession, checkSession])

  const refresh = useCallback(async () => {
    if (!storage.getToken()) {
      signedOut()
      return
    }
    await loadMe()
  }, [loadMe, signedOut])

  useEffect(() => {
    setSessionEndedHandler(() => signedOut('Your session ended. Please sign in again.'))
    // When the page opens with a saved session, check it. Without one, the login page shows already.
    if (storage.getToken()) checkSession().then(applySession)
    return () => setSessionEndedHandler(() => {})
  }, [checkSession, applySession, signedOut])

  const login = useCallback(async (username, password) => {
    const result = await apiRequest('/api/auth/login', { method: 'POST', body: { username, password } })
    storage.setToken(result.token)
    await loadMe()
  }, [loadMe])

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' })
    } catch {
      // Even if the backend cannot be reached, this browser forgets the session.
    }
    signedOut()
  }, [signedOut])

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    await apiRequest('/api/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } })
    await loadMe()
  }, [loadMe])

  // Approves this browser as a shop computer using a one-time code.
  const pairComputer = useCallback(async (code, name) => {
    const result = await apiRequest('/api/devices/pair', { method: 'POST', body: { code, name } })
    storage.setDeviceKey(result.deviceKey)
    await loadMe()
  }, [loadMe])

  const value = useMemo(
    () => ({ ...state, login, logout, changePassword, pairComputer, refresh }),
    [state, login, logout, changePassword, pairComputer, refresh],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
