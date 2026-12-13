// Local subset derived from postman/dependencies/stripe-sandbox.openapi.json.
// Test fixture only; no real cards, keys, customers or charges. Unsupported operations fail explicitly.
const http = require('http');
const price = { id: 'price_fixture', object: 'price', active: true, livemode: false, currency: 'usd', unit_amount: 1000, recurring: { interval: 'month', interval_count: 1 } };
const sessions = new Map();
const subscriptions = new Map();
http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const reply = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
  if (req.headers.authorization !== 'Bearer sk_test_public_fixture' || req.headers['stripe-version'] !== '2025-06-30.basil') return reply(401, { error: 'Expected public fixture credentials and pinned version' });
  if (req.method === 'GET' && path === '/v1/prices/price_fixture') {
    // Cross a clock-second boundary to expose expires_at computed at the creation minimum.
    await new Promise(resolve => setTimeout(resolve, 1100));
    return reply(200, price);
  }
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 65536) return reply(413, { error: 'Too large' }); }
  const form = new URLSearchParams(raw);
  if (req.method === 'POST' && path === '/v1/checkout/sessions') {
    const expires = Number(form.get('expires_at'));
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isInteger(expires) || expires < now + 1800 || expires > now + 86400) return reply(400, { error: 'expires_at must be 30 minutes to 24 hours after session creation' });
    const attempt = form.get('subscription_data[metadata][checkout_id]');
    if (form.get('mode') !== 'subscription' || form.get('client_reference_id') !== attempt || form.get('line_items[0][price]') !== price.id || form.get('line_items[0][quantity]') !== '1' || !/^[0-9a-f-]{36}$/.test(attempt || '') || req.headers['idempotency-key'] !== `billing.checkout:${attempt}`) return reply(400, { error: 'Invalid fixture checkout contract' });
    if (!sessions.has(attempt)) {
      const suffix = attempt.replaceAll('-', '');
      const id = `cs_test_${suffix}`;
      const sub = `sub_${suffix}`;
      sessions.set(attempt, { id, object: 'checkout.session', livemode: false, mode: 'subscription', client_reference_id: attempt, status: 'complete', payment_status: 'paid', currency: 'usd', amount_subtotal: 1000, amount_total: 1000, total_details: { amount_discount: 0, amount_tax: 0 }, subscription: sub, url: `https://checkout.stripe.com/c/pay/${id}` });
      subscriptions.set(sub, { id: sub, object: 'subscription', livemode: false, status: 'active', cancel_at_period_end: false, pause_collection: null, metadata: { checkout_id: attempt }, items: { has_more: false, data: [{ quantity: 1, current_period_end: Math.floor(Date.now() / 1000) + 86400, price }] } });
    }
    // Simulated completion is immediate; real Checkout requires a browser and Stripe sandbox credentials.
    return reply(200, sessions.get(attempt));
  }
  if (req.method === 'GET' && path.startsWith('/v1/checkout/sessions/')) {
    const session = [...sessions.values()].find(value => path.endsWith('/' + value.id));
    return reply(session ? 200 : 404, session || { error: 'Unknown fixture session' });
  }
  if (req.method === 'POST' && /^\/v1\/checkout\/sessions\/[^/]+\/expire$/.test(path)) {
    const id = path.split('/')[4];
    const session = [...sessions.values()].find(value => value.id === id);
    if (!session) return reply(404, { error: 'Unknown fixture session' });
    if (session.status !== 'open') return reply(400, { error: 'Only open sessions can expire' });
    if (req.headers['idempotency-key'] !== `billing.delete.expire:${id}` || raw) return reply(400, { error: 'Invalid fixture expiry contract' });
    session.status = 'expired'; session.url = null;
    return reply(200, session);
  }
  if (path.startsWith('/v1/subscriptions/')) {
    const sub = subscriptions.get(path.slice('/v1/subscriptions/'.length));
    if (!sub) return reply(404, { error: 'Unknown fixture subscription' });
    if (req.method === 'GET') return reply(200, sub);
    if (req.method === 'DELETE') {
      if (raw || req.headers['idempotency-key']) return reply(400, { error: 'Deletion must not request invoicing or proration' });
      sub.status = 'canceled'; sub.cancel_at_period_end = false;
      return reply(200, sub);
    }
    if (req.method === 'POST' && form.get('cancel_at_period_end') === 'true' && req.headers['idempotency-key'] === `billing.cancel:${sub.id}`) {
      sub.cancel_at_period_end = true;
      return reply(200, sub);
    }
  }
  reply(501, { error: 'Operation outside the documented simulation subset' });
}).listen(process.env.PORT || 4500);
