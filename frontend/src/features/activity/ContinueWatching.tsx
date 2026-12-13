import type { Account } from '../../services/identity'
import { LibraryPage } from './LibraryPage'

export function ContinueWatching({ account }: { account: Account | null }) {
  return <LibraryPage account={account} kind="continue" />
}
