package com.movieplatform.billing.internal;

import com.movieplatform.billing.BillingEntitlements;
import com.movieplatform.identity.VerifiedAccounts;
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
    Billing(JdbcTemplate jdbc,PlatformTransactionManager manager,VerifiedAccounts accounts,StripeClient stripe,JobQueue jobs) {
        this.jdbc=jdbc; this.tx=new TransactionTemplate(manager); this.accounts=accounts; this.stripe=stripe; this.jobs=jobs;
    }
    Checkout checkout(UUID account) {
        if (!accounts.isVerified(account)) throw new BillingProblem(403);
        if (!stripe.configured()) throw new BillingProblem(503);
        // A lost webhook must not let an already completed checkout create a second subscription.
        var expired=jdbc.query("SELECT checkout_session_id FROM billing_accounts WHERE account_id=? AND status='free' AND checkout_expires_at<CURRENT_TIMESTAMP AND checkout_session_id IS NOT NULL",
                (rs,n)->rs.getString(1),account);
        if (!expired.isEmpty()) {
            var state=stripe.checkoutState(expired.getFirst());
            if (state.status().equals("complete")) {
                refresh(state.subscriptionId());
                if (subscription(account).status().equals("free")) throw new BillingProblem(503);
            } else if (!state.status().equals("expired")) throw new BillingProblem(503);
        }
        var attempt=tx.execute(s->{
            jdbc.update("INSERT INTO billing_accounts(account_id,checkout_id,checkout_expires_at) VALUES (?,?,CURRENT_TIMESTAMP+INTERVAL '65 minutes') ON CONFLICT DO NOTHING",account,UUID.randomUUID());
            var row=jdbc.queryForMap("SELECT * FROM billing_accounts WHERE account_id=? FOR UPDATE",account);
            String state=(String)row.get("status");
            if (!state.equals("free") && !state.equals("canceled") && !state.equals("incomplete_expired")) throw new BillingProblem(409);
            if (((Timestamp)row.get("checkout_expires_at")).toInstant().isBefore(Instant.now()) || (!state.equals("free") && row.get("subscription_id")!=null)) {
                jdbc.update("UPDATE billing_accounts SET checkout_id=?,checkout_expires_at=CURRENT_TIMESTAMP+INTERVAL '65 minutes',checkout_url=NULL,checkout_session_id=NULL,subscription_id=NULL,status='free',period_end=NULL,cancel_at_period_end=false,cancellation_pending=false,generation=generation+1 WHERE account_id=?",UUID.randomUUID(),account);
                row=jdbc.queryForMap("SELECT * FROM billing_accounts WHERE account_id=?",account);
            }
            return new Attempt((UUID)row.get("checkout_id"),((Timestamp)row.get("checkout_expires_at")).toInstant(),(String)row.get("checkout_url"));
        });
        if (attempt.url()!=null) return new Checkout(attempt.url(),true);
        // Persisted reserve includes a five-minute buffer after the provider session expiry.
        var remote=stripe.checkout(attempt.id(),attempt.expires().minusSeconds(300).getEpochSecond());
        int updated=jdbc.update("UPDATE billing_accounts SET checkout_url=?,checkout_session_id=? WHERE account_id=? AND checkout_id=? AND checkout_expires_at>CURRENT_TIMESTAMP",remote.url(),remote.id(),account,attempt.id());
        if (updated!=1) throw new BillingProblem(409);
        return new Checkout(remote.url(),true);
    }
    Subscription subscription(UUID account) {
        return jdbc.query("SELECT status,period_end,cancel_at_period_end,cancellation_pending FROM billing_accounts WHERE account_id=?",(rs,n)->{
            Instant end=rs.getTimestamp("period_end")==null?null:rs.getTimestamp("period_end").toInstant();
            String state=rs.getString("status");
            return new Subscription(state,end,rs.getBoolean("cancel_at_period_end"),rs.getBoolean("cancellation_pending"),state.equals("active")&&end!=null&&end.isAfter(Instant.now()),true);
        },account).stream().findFirst().orElse(new Subscription("free",null,false,false,false,true));
    }
    public boolean hasPremium(UUID account) { return subscription(account).premium(); }
    void cancel(UUID account) {
        tx.executeWithoutResult(s->{
            int updated=jdbc.update("UPDATE billing_accounts SET cancellation_pending=true WHERE account_id=? AND subscription_id IS NOT NULL AND status NOT IN ('canceled','incomplete_expired') AND NOT cancel_at_period_end AND NOT cancellation_pending",account);
            if (updated==1) {
                UUID attempt=jdbc.queryForObject("SELECT checkout_id FROM billing_accounts WHERE account_id=?",UUID.class,account);
                jobs.enqueue(new JobRequest("billing.cancel","{\"accountId\":\""+account+"\"}","billing.cancel:"+attempt));
            }
        });
    }
    void performCancellation(UUID account) {
        var rows=jdbc.query("SELECT subscription_id FROM billing_accounts WHERE account_id=? AND cancellation_pending",(rs,n)->rs.getString(1),account);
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
        var matches=jdbc.query("UPDATE billing_accounts SET generation=generation+1 WHERE checkout_id=? AND (subscription_id IS NULL OR subscription_id=?) RETURNING account_id,generation",
                (rs,n)->new Fence(rs.getObject(1,UUID.class),rs.getLong(2)),first.checkoutId(),sub);
        if (matches.isEmpty()) return;
        Fence fence=matches.getFirst();
        StripeSubscription current=stripe.subscription(sub);
        if (!current.checkoutId().equals(first.checkoutId())) throw new BillingProblem(503);
        int updated=jdbc.update("""
                UPDATE billing_accounts SET subscription_id=?,status=?,period_end=?,cancel_at_period_end=?,
                  cancellation_pending=CASE WHEN ? OR ? IN ('canceled','incomplete_expired') THEN false ELSE cancellation_pending END,
                  updated_at=CURRENT_TIMESTAMP
                WHERE account_id=? AND checkout_id=? AND generation=?
                """,sub,current.status(),current.periodEnd()==null?null:Timestamp.from(current.periodEnd()),current.cancelAtPeriodEnd(),
                current.cancelAtPeriodEnd(),current.status(),fence.account(),current.checkoutId(),fence.generation());
        if (updated!=1) throw new BillingProblem(503); // Retry superseded work, never publish an older response.
    }
    private record Attempt(UUID id,Instant expires,String url) { }
    private record Fence(UUID account,long generation) { }
}

record Checkout(String url,boolean sandbox) { }
record Subscription(String status,Instant periodEnd,boolean cancelAtPeriodEnd,boolean cancellationPending,boolean premium,boolean sandbox) { }
class BillingProblem extends RuntimeException {
    private final int status;
    BillingProblem(int status) { super("Sandbox billing request failed"); this.status=status; }
    int status() { return status; }
}
