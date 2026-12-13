import { Bell, CreditCard, Languages, ShieldCheck, UserRound, WalletCards, LockKeyhole } from 'lucide-react'

export const accountSections = [
  { id: 'profile', label: 'Profile', description: 'The details that make this space yours.', icon: UserRound },
  { id: 'security', label: 'Security', description: 'Protect your account and control access.', icon: ShieldCheck },
  { id: 'subscription', label: 'Subscription', description: 'Your membership, on your terms.', icon: CreditCard },
  { id: 'billing', label: 'Billing', description: 'Payment information and billing availability.', icon: WalletCards },
  { id: 'preferences', label: 'Preferences', description: 'Set the scene for your next viewing.', icon: Languages },
  { id: 'notifications', label: 'Notifications', description: 'Understand how we contact you.', icon: Bell },
  { id: 'privacy', label: 'Privacy', description: 'Manage your viewing data and account.', icon: LockKeyhole },
] as const
export type AccountSection = typeof accountSections[number]['id']
