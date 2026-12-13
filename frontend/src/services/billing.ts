export interface SubscriptionPlan {
  id: string
  name: string
  amountMinor: number
  currency: string
  interval: 'month' | 'year' | null
  quality: string
  simultaneousStreams: number
  features: string[]
  fullFilmPlayback: boolean
}
export type BillingPlan = { sandbox: boolean; notice: string; available: boolean; plan: string; plans?: SubscriptionPlan[] }
export type BillingSubscription = { status: string; periodEnd: string | null; cancelAtPeriodEnd: boolean; cancellationPending: boolean; premium: boolean; sandbox: boolean }
export interface PaymentReceipt {
  status: 'none' | 'pending' | 'succeeded' | 'expired'
  sandbox: boolean
  reference: string | null
  plan: SubscriptionPlan | null
  subtotalMinor: number | null
  discountMinor: number | null
  taxMinor: number | null
  totalMinor: number | null
  currency: string | null
  paymentStatus: string | null
  checkoutStatus: string | null
  subscription: BillingSubscription
}

export function hostedCheckout(url: string): string {
  const parsed = new URL(url)
  if (parsed.origin !== 'https://checkout.stripe.com' || !/^\/[cg]\/pay\/cs_test_[^/]+$/.test(parsed.pathname) || parsed.username || parsed.password) throw new Error('Invalid hosted checkout URL')
  return parsed.href
}
