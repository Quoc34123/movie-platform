import { createContext, useContext } from 'react'

export const AccountSessionContext = createContext<null | (() => void)>(null)
export function useAccountSession() { return useContext(AccountSessionContext) }
