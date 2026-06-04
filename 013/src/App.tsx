import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import Login from '@/pages/Login'
import Documents from '@/pages/Documents'
import Editor from '@/pages/Editor'
import { useAuthStore } from '@/stores/auth'
import { useSyncStore } from '@/stores/sync'
import { connectWebSocket, disconnectWebSocket } from '@/lib/sync'

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  if (!isAuthenticated) return <Navigate to="/login" replace />
  return <>{children}</>
}

export default function App() {
  const initAuth = useAuthStore((s) => s.init)
  const token = useAuthStore((s) => s.token)
  const initSync = useSyncStore((s) => s.init)

  useEffect(() => {
    initAuth()
    const cleanup = initSync()
    return cleanup
  }, [])

  useEffect(() => {
    if (token) {
      connectWebSocket(token)
    } else {
      disconnectWebSocket()
    }
  }, [token])

  return (
    <Router>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<ProtectedRoute><Documents /></ProtectedRoute>} />
        <Route path="/doc/:id" element={<ProtectedRoute><Editor /></ProtectedRoute>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Router>
  )
}
