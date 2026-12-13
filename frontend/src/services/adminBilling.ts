import type { SubscriptionPlan } from './billing'
export interface BillingCustomer { id: string; email: string; name: string | null }
export interface AdminPlan extends SubscriptionPlan { activeSubscribers: number | null; status: string }
export interface AdminPlanCatalog { sandbox: boolean; available: boolean; observedAt: string; plans: AdminPlan[] }
export interface SubscriptionRow { accountId: string; customer: BillingCustomer | null; reference: string; status: string; periodEnd: string | null; cancelAtPeriodEnd: boolean; cancellationPending: boolean; premium: boolean; updatedAt: string }
export interface CheckoutRow { accountId: string; customer: BillingCustomer | null; reference: string | null; reservationId: string; reservedAt: string; expiresAt: string; paymentStatus: null; amountMinor: null; currency: null; paymentMethod: null }
export interface AdminBillingQuery { limit?: number; before?: string; q?: string; status?: string; from?: string; to?: string }
export interface BillingPage<T> { items: T[]; nextCursor: string | null }
export interface BillingAnalytics { sandbox: boolean; observedAt: string; from: string; to: string; registrations: { total: number; daily: { date: string; count: number }[] }; subscriptions: { activeSubscribers: number; scheduledCancellations: number; cancellationRequests: number; statusCounts: { status: string; count: number }[] } }
export function billingQuery(query: AdminBillingQuery) { const params = new URLSearchParams(); for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== '') params.set(key, String(value)); return params.toString() }
