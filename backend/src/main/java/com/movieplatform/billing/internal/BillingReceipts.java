package com.movieplatform.billing.internal;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.UUID;

/** Read-only snapshot of the latest owned reservation, never an entitlement writer. */
@Service
class BillingReceipts {
    private final JdbcTemplate jdbc;
    private final StripeClient stripe;
    private final Billing billing;
    BillingReceipts(JdbcTemplate jdbc, StripeClient stripe, Billing billing) {
        this.jdbc=jdbc; this.stripe=stripe; this.billing=billing;
    }
    PaymentReceipt latest(UUID account) {
        Snapshot initial=snapshot(account);
        if (initial==null) return empty("none",account);
        if (initial.session()==null) return empty("pending",account);
        StripePayment remote=stripe.payment(initial.session(),initial.attempt());
        Snapshot current=snapshot(account);
        if (current==null || !current.equals(initial)) throw new BillingProblem(409);
        String status=remote.status().equals("expired")?"expired":remote.status().equals("complete") &&
                (remote.paymentStatus().equals("paid") || remote.paymentStatus().equals("no_payment_required") && Long.valueOf(0).equals(remote.total()))?"succeeded":"pending";
        return new PaymentReceipt(status,true,initial.session(),premium(),remote.subtotal(),remote.discount(),remote.tax(),remote.total(),remote.currency(),remote.paymentStatus(),remote.status(),billing.subscription(account));
    }
    private PaymentReceipt empty(String status,UUID account) {
        return new PaymentReceipt(status,true,null,status.equals("none")?null:premium(),null,null,null,null,null,null,null,billing.subscription(account));
    }
    private BillingCatalog.Plan premium() { return BillingCatalog.plans().stream().filter(p->p.id().equals("premium")).findFirst().orElseThrow(); }
    private Snapshot snapshot(UUID account) {
        return jdbc.query("SELECT checkout_id,checkout_session_id,deletion_requested FROM billing_accounts WHERE account_id=?",(rs,n)->{
            if (rs.getBoolean("deletion_requested")) throw new BillingProblem(409);
            return new Snapshot(rs.getObject("checkout_id",UUID.class),rs.getString("checkout_session_id"));
        },account).stream().findFirst().orElse(null);
    }
    private record Snapshot(UUID attempt,String session) { }
}
record PaymentReceipt(String status,boolean sandbox,String reference,BillingCatalog.Plan plan,Long subtotalMinor,
                      Long discountMinor,Long taxMinor,Long totalMinor,String currency,String paymentStatus,
                      String checkoutStatus,Subscription subscription) { }
