import { create } from 'zustand'

interface AuthState {
  token: string | null
  userId: string | null
  email: string | null
  isAuthenticated: boolean
  login: (token: string, userId: string, email: string) => void
  logout: () => void
  init: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  userId: null,
  email: null,
  isAuthenticated: false,
  login: (token, userId, email) => {
    localStorage.setItem('auth_token', token)
    localStorage.setItem('auth_user_id', userId)
    localStorage.setItem('auth_email', email)
    set({ token, userId, email, isAuthenticated: true })
  },
  logout: () => {
    localStorage.removeItem('auth_token')
    localStorage.removeItem('auth_user_id')
    localStorage.removeItem('auth_email')
    set({ token: null, userId: null, email: null, isAuthenticated: false })
  },
  init: () => {
    const token = localStorage.getItem('auth_token')
    const userId = localStorage.getItem('auth_user_id')
    const email = localStorage.getItem('auth_email')
    if (token && userId) {
      set({ token, userId, email, isAuthenticated: true })
    }
  },
}))
