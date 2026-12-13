import type { BillingPlan, BillingSubscription, PaymentReceipt, SubscriptionPlan } from '../../services/billing'

export const checkoutPath = '/checkout?plan=premium'
export const checkoutEligible = (value: BillingSubscription) => value.sandbox && ['free', 'canceled', 'incomplete_expired'].includes(value.status) && !value.premium
export function validCatalog(value: BillingPlan) {
  return value.sandbox && !!value.plans?.length && value.plans.every(plan =>
    ['free', 'premium'].includes(plan.id) && typeof plan.name === 'string' && !!plan.name.trim() &&
    typeof plan.quality === 'string' && typeof plan.fullFilmPlayback === 'boolean' && Number.isSafeInteger(plan.amountMinor) && plan.amountMinor >= 0 &&
    /^[a-z]{3}$/.test(plan.currency) && [null, 'month'].includes(plan.interval) &&
    Number.isInteger(plan.simultaneousStreams) && plan.simultaneousStreams > 0 &&
    Array.isArray(plan.features) && plan.features.every(feature => typeof feature === 'string')) &&
    new Set(value.plans.map(plan => plan.id)).size === value.plans.length
}
export function formatMoney(amount: number | null, currency: string | null) {
  if (amount === null || !currency) return 'Not available'
  const formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
  // Stripe keeps two-decimal request units for these backward-compatible currencies.
  const digits = ['isk', 'ugx'].includes(currency.toLowerCase()) ? 2 : formatter.resolvedOptions().maximumFractionDigits
  return formatter.format(amount / 10 ** (digits ?? 2))
}
export function planPrice(plan: SubscriptionPlan) { return formatMoney(plan.amountMinor, plan.currency) }
export function samePlan(left: SubscriptionPlan, right: SubscriptionPlan) {
  return left.id === right.id && left.name === right.name && left.amountMinor === right.amountMinor && left.currency === right.currency && left.interval === right.interval &&
    left.quality === right.quality && left.simultaneousStreams === right.simultaneousStreams && left.fullFilmPlayback === right.fullFilmPlayback && JSON.stringify(left.features) === JSON.stringify(right.features)
}
export function validReceipt(receipt: PaymentReceipt) {
  if (!receipt.sandbox || !receipt.subscription?.sandbox || !['none', 'pending', 'succeeded', 'expired'].includes(receipt.status)) return false
  if (receipt.status !== 'succeeded') return true
  return receipt.checkoutStatus === 'complete' && !!receipt.reference?.startsWith('cs_test_') && receipt.plan?.id === 'premium' &&
    receipt.totalMinor !== null && Number.isSafeInteger(receipt.totalMinor) && receipt.totalMinor >= 0 && !!receipt.currency?.match(/^[a-z]{3}$/) &&
    (receipt.paymentStatus === 'paid' || receipt.paymentStatus === 'no_payment_required' && receipt.totalMinor === 0)
}
export function awaitingActivation(receipt: PaymentReceipt) {
  return receipt.status === 'succeeded' && !receipt.subscription.premium && ['free', 'incomplete'].includes(receipt.subscription.status)
}
