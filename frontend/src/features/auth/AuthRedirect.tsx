import { Navigate, useLocation } from 'react-router-dom'
import { safeDestination } from './authModel'

export function LoginRedirect() {
  const location = useLocation()
  return <Navigate replace to={`/login?next=${encodeURIComponent(safeDestination(location.pathname + location.search))}`} />
}
