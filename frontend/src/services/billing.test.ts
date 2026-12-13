import { expect, it } from 'vitest'
import { hostedCheckout } from './billing'

it('allows only the HTTPS Stripe hosted checkout origin', () => {
  expect(hostedCheckout('https://checkout.stripe.com/c/pay/cs_test_fixture')).toBe('https://checkout.stripe.com/c/pay/cs_test_fixture')
  expect(hostedCheckout('https://checkout.stripe.com/g/pay/cs_test_fixture')).toBe('https://checkout.stripe.com/g/pay/cs_test_fixture')
  for (const url of ['javascript:alert(1)', 'http://checkout.stripe.com/c/pay/x', 'https://checkout.stripe.com.attacker.test/c/pay/x', 'https://checkout.stripe.com@attacker.test/c/pay/x', 'https://checkout.stripe.com:444/c/pay/x']) {
    expect(() => hostedCheckout(url)).toThrow()
  }
})
