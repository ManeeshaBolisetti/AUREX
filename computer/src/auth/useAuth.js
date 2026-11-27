import { createContext, useContext } from 'react'

export const AuthContext = createContext(null)

// Gives any page access to who is signed in, and the sign-in/sign-out actions.
export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
