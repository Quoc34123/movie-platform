import { expect, it } from 'vitest'
import { formatMoney, validReceipt } from './billingModel'
import type { PaymentReceipt } from '../../services/billing'

it('formats provider minor units for USD and zero-decimal VND without reusing catalog currency', () => {
  expect(formatMoney(2375, 'usd')).toBe('$23.75')
  expect(formatMoney(271300, 'vnd')).toContain('271,300')
  expect(formatMoney(null, 'usd')).toBe('Not available')
})
it('rejects internally inconsistent success payloads rather than rendering a successful receipt', () => {
  expect(validReceipt({ status: 'succeeded', sandbox: true, subscription: { sandbox: true }, checkoutStatus: 'open', paymentStatus: 'unpaid' } as PaymentReceipt)).toBe(false)
})
