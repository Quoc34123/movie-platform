export type BillingPlan = { sandbox: boolean; notice: string; available: boolean; plan: string }
export type BillingSubscription = { status: string; periodEnd: string | null; cancelAtPeriodEnd: boolean; cancellationPending: boolean; premium: boolean; sandbox: boolean }

export function hostedCheckout(url: string): string {
  const parsed = new URL(url)
  if (parsed.origin !== 'https://checkout.stripe.com' || !parsed.pathname.startsWith('/c/pay/') || parsed.username || parsed.password) throw new Error('Invalid hosted checkout URL')
  return parsed.href
}
