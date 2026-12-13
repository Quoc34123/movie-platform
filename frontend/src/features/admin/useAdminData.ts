import { createContext, useContext } from 'react'
import type { AdminSnapshot } from '../../services/admin'
export interface AdminState { snapshot: AdminSnapshot | null; loading: boolean; error: string; denied: boolean; expired: boolean; ensureSnapshot?: () => void; refresh: () => void; reportFailure: (error: unknown) => void }
export const AdminContext = createContext<AdminState | null>(null)
export function useAdminData() { const state = useContext(AdminContext); if (!state) throw new Error('Admin data provider required'); return state }
