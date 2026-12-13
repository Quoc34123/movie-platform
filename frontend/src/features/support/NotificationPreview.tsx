import { NotificationInbox } from './NotificationCenter'
import s from './Support.module.css'
export default function NotificationPreview() {
  return <main className={s.page}><h1>Notification component preview</h1><p>Development fixtures only. These are not delivered messages. Changes last until this page reloads.</p><NotificationInbox initialItems={[{ id: 'a', title: 'Example account update', body: 'A development fixture for testing unread states.', category: 'account', createdAt: '2026-12-13T10:00:00Z', read: false }, { id: 'b', title: 'Example billing update', body: 'A development fixture, not a payment confirmation.', category: 'billing', createdAt: '2026-12-12T10:00:00Z', read: false }, { id: 'c', title: 'Example playback update', body: 'A read notification fixture.', category: 'playback', createdAt: '2026-12-11T10:00:00Z', read: true }]} markRead={async () => {}} /></main>
}
