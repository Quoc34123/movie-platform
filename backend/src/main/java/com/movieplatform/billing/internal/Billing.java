package com.movieplatform.billing.internal;

import com.movieplatform.billing.BillingEntitlements;
import com.movieplatform.identity.VerifiedAccounts;
import com.movieplatform.identity.ActiveAccounts;
import com.movieplatform.jobs.JobQueue;
import com.movieplatform.jobs.JobRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;

@Service
class Billing implements BillingEntitlements {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final VerifiedAccounts accounts;
    private final StripeClient stripe;
    private final JobQueue jobs;
    private final ActiveAccounts activeAccounts;
    Billing(JdbcTemplate jdbc,PlatformTransactionManager manager,VerifiedAccounts accounts,StripeClient stripe,JobQueue jobs,ActiveAccounts activeAccounts) {
        this.jdbc=jdbc; this.tx=new TransactionTemplate(manager); this.accounts=accounts; this.stripe=stripe; this.jobs=jobs;
        this.activeAccounts=activeAccounts;
    }
    Checkout checkout(UUID account) {
        if (!accounts.isVerified(account)) throw new BillingProblem(403);
        if (!stripe.configured()) throw new BillingProblem(503);
        // A lost webhook must not let an already completed checkout create a second subscription.
        var existing=jdbc.query("SELECT checkout_session_id,checkout_expires_at FROM billing_accounts WHERE account_id=? AND status='free' AND NOT deletion_requested AND checkout_session_id IS NOT NULL",
                (rs,n)->new ExistingCheckout(rs.getString(1),rs.getTimestamp(2).toInstant()),account);
        if (!existing.isEmpty()) {
            ExistingCheckout previous=existing.getFirst();
            var state=stripe.checkoutState(previous.id());
            if (state.status().equals("complete")) {
                refresh(state.subscriptionId());
                if (subscription(account).status().equals("free")) throw new BillingProblem(503);
            } else if (state.status().equals("expired")) {
                // Provider expiry precedes the local reservation buffer. Never send users back to an expired URL.
                int changed=jdbc.update("UPDATE billing_accounts SET checkout_expires_at=LEAST(checkout_expires_at,clock_timestamp()-INTERVAL '1 second') WHERE account_id=? AND checkout_session_id=? AND status='free' AND NOT deletion_requested",account,previous.id());
                if (changed!=1) throw new BillingProblem(409);
            } else if (previous.expires().isBefore(Instant.now())) throw new BillingProblem(503);
        }
        var attempt=tx.execute(s->{
            // Same lock order as deletion: Identity first, then Billing. No remote calls here.
            if (!activeAccounts.lockVerified(account)) throw new BillingProblem(403);
            jdbc.update("INSERT INTO billing_accounts(account_id,checkout_id,checkout_expires_at) VALUES (?,?,CURRENT_TIMESTAMP+INTERVAL '65 minutes') ON CONFLICT DO NOTHING",account,UUID.randomUUID());
            var row=jdbc.queryForMap("SELECT * FROM billing_accounts WHERE account_id=? FOR UPDATE",account);
            if (Boolean.TRUE.equals(row.get("deletion_requested"))) throw new BillingProblem(403);
            String state=(String)row.get("status");
            if (!state.equals("free") && !state.equals("canceled") && !state.equals("incomplete_expired")) throw new BillingProblem(409);
            if (state.equals("free") && row.get("checkout_session_id")==null && ((Timestamp)row.get("checkout_expires_at")).toInstant().isBefore(Instant.now())) {
                // An expired reservation with a lost provider response may still have a subscription.
                // Preserve its routing identity for reconciliation/deletion instead of orphaning it.
                throw new BillingProblem(503);
            }
            if (((Timestamp)row.get("checkout_expires_at")).toInstant().isBefore(Instant.now()) || (!state.equals("free") && row.get("subscription_id")!=null)) {
                jdbc.update("UPDATE billing_accounts SET checkout_id=?,checkout_expires_at=CURRENT_TIMESTAMP+INTERVAL '65 minutes',checkout_reserved_at=CURRENT_TIMESTAMP,checkout_url=NULL,checkout_session_id=NULL,subscription_id=NULL,status='free',period_end=NULL,cancel_at_period_end=false,cancellation_pending=false,generation=generation+1 WHERE account_id=?",UUID.randomUUID(),account);
                row=jdbc.queryForMap("SELECT * FROM billing_accounts WHERE account_id=?",account);
            }
            return new Attempt((UUID)row.get("checkout_id"),((Timestamp)row.get("checkout_expires_at")).toInstant(),(String)row.get("checkout_url"));
        });
        if (attempt.url()!=null) {
            if (deleting(account)) throw new BillingProblem(403);
            return new Checkout(attempt.url(),true);
        }
        // Persisted reserve includes a five-minute buffer after the provider session expiry.
        var remote=stripe.checkout(attempt.id(),attempt.expires().minusSeconds(300).getEpochSecond());
        // Even after deletion, retain the response reference for cleanup; never publish its URL.
        var published=jdbc.query("UPDATE billing_accounts SET checkout_url=CASE WHEN deletion_requested THEN NULL ELSE ? END,checkout_session_id=? WHERE account_id=? AND checkout_id=? RETURNING NOT deletion_requested AND checkout_expires_at>clock_timestamp()",
                (rs,n)->rs.getBoolean(1),remote.url(),remote.id(),account,attempt.id());
        if (published.isEmpty() || !published.getFirst()) throw new BillingProblem(409);
        return new Checkout(remote.url(),true);
    }
    Subscription subscription(UUID account) {
        return jdbc.query("SELECT status,period_end,cancel_at_period_end,cancellation_pending FROM billing_accounts WHERE account_id=? AND NOT deletion_requested",(rs,n)->{
            Instant end=rs.getTimestamp("period_end")==null?null:rs.getTimestamp("period_end").toInstant();
            String state=rs.getString("status");
            return new Subscription(state,end,rs.getBoolean("cancel_at_period_end"),rs.getBoolean("cancellation_pending"),state.equals("active")&&end!=null&&end.isAfter(Instant.now()),true);
        },account).stream().findFirst().orElse(new Subscription("free",null,false,false,false,true));
    }
    public boolean hasPremium(UUID account) { return subscription(account).premium(); }
    void cancel(UUID account) {
        tx.executeWithoutResult(s->{
            int updated=jdbc.update("UPDATE billing_accounts SET cancellation_pending=true WHERE account_id=? AND NOT deletion_requested AND subscription_id IS NOT NULL AND status NOT IN ('canceled','incomplete_expired') AND NOT cancel_at_period_end AND NOT cancellation_pending",account);
            if (updated==1) {
                UUID attempt=jdbc.queryForObject("SELECT checkout_id FROM billing_accounts WHERE account_id=?",UUID.class,account);
                jobs.enqueue(new JobRequest("billing.cancel","{\"accountId\":\""+account+"\"}","billing.cancel:"+attempt));
            }
        });
    }
    void performCancellation(UUID account) {
        var rows=jdbc.query("SELECT subscription_id FROM billing_accounts WHERE account_id=? AND NOT deletion_requested AND cancellation_pending",(rs,n)->rs.getString(1),account);
        if (rows.isEmpty()) return;
        String sub=rows.getFirst();
        refresh(sub);
        if (!subscription(account).cancellationPending()) return;
        stripe.cancel(sub); // Stable idempotency key at provider; remote call never inside tx.
        refresh(sub);
        if (subscription(account).cancellationPending()) throw new BillingProblem(503);
    }
    void sync(String eventId) {
        String sub=jdbc.queryForObject("SELECT subscription_id FROM billing_events WHERE id=?",String.class,eventId);
        refresh(sub);
    }
    private void refresh(String sub) {
        // Bind first, then fence a second read. Metadata alone cannot introduce an unknown checkout.
        StripeSubscription first=stripe.subscription(sub);
        var matches=jdbc.query("UPDATE billing_accounts SET generation=generation+1 WHERE checkout_id=? AND NOT deletion_requested AND (subscription_id IS NULL OR subscription_id=?) RETURNING account_id,generation",
                (rs,n)->new Fence(rs.getObject(1,UUID.class),rs.getLong(2)),first.checkoutId(),sub);
        if (matches.isEmpty()) return;
        Fence fence=matches.getFirst();
        StripeSubscription current=stripe.subscription(sub);
        if (!current.checkoutId().equals(first.checkoutId())) throw new BillingProblem(503);
        int updated=jdbc.update("""
                UPDATE billing_accounts SET subscription_id=?,status=?,period_end=?,cancel_at_period_end=?,
                  cancellation_pending=CASE WHEN ? OR ? IN ('canceled','incomplete_expired') THEN false ELSE cancellation_pending END,
                  updated_at=CURRENT_TIMESTAMP
                WHERE account_id=? AND checkout_id=? AND generation=? AND NOT deletion_requested
                """,sub,current.status(),current.periodEnd()==null?null:Timestamp.from(current.periodEnd()),current.cancelAtPeriodEnd(),
                current.cancelAtPeriodEnd(),current.status(),fence.account(),current.checkoutId(),fence.generation());
        if (updated!=1) throw new BillingProblem(503); // Retry superseded work, never publish an older response.
    }
    private record Attempt(UUID id,Instant expires,String url) { }
    private record ExistingCheckout(String id,Instant expires) { }
    private record Fence(UUID account,long generation) { }
    private boolean deleting(UUID account) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM billing_accounts WHERE account_id=? AND deletion_requested)",Boolean.class,account));
    }
}

record Checkout(String url,boolean sandbox) { }
record Subscription(String status,Instant periodEnd,boolean cancelAtPeriodEnd,boolean cancellationPending,boolean premium,boolean sandbox) { }
class BillingProblem extends RuntimeException {
    private final int status;
    BillingProblem(int status) { super("Sandbox billing request failed"); this.status=status; }
    int status() { return status; }
}
