package com.movieplatform.billing.internal;

import com.movieplatform.identity.AccountDeletionParticipant;
import com.movieplatform.identity.AccountDeletionRequested;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.UUID;

/** Local tombstone and idempotent remote closure. Never hold a transaction across Stripe calls. */
@Service
class BillingAccountDeletion implements AccountDeletionParticipant {
    private final JdbcTemplate jdbc;
    private final StripeClient stripe;
    BillingAccountDeletion(JdbcTemplate jdbc,StripeClient stripe) { this.jdbc=jdbc; this.stripe=stripe; }

    @EventListener
    @Transactional(propagation=Propagation.MANDATORY)
    public void requested(AccountDeletionRequested event) {
        jdbc.update("UPDATE billing_accounts SET deletion_requested=true,checkout_url=NULL,cancellation_pending=false,generation=generation+1,updated_at=clock_timestamp() WHERE account_id=?",event.accountId());
    }

    @Override
    @Transactional(propagation=Propagation.NEVER)
    public void erase(UUID account) {
        var rows=jdbc.query("SELECT checkout_id,checkout_session_id,subscription_id,checkout_expires_at,checkout_reserved_at,provider_closed_at FROM billing_accounts WHERE account_id=? AND deletion_requested",
                (rs,n)->new Closure(rs.getObject("checkout_id",UUID.class),rs.getString("checkout_session_id"),rs.getString("subscription_id"),rs.getTimestamp("checkout_expires_at").toInstant(),rs.getTimestamp("checkout_reserved_at").toInstant(),rs.getTimestamp("provider_closed_at")!=null),account);
        if (rows.isEmpty() || rows.getFirst().closed()) return;
        var closure=rows.getFirst();
        // Cancel the subscription we already know even if ambiguous checkout recovery must wait.
        if (closure.subscription()!=null) stripe.cancelImmediately(closure.subscription(),closure.attempt());
        String session=closure.session();
        if (session==null) {
            // POST keys can be pruned after 24h. Never treat a missing reference as no subscription.
            if (!closure.reserved().plusSeconds(23*3600).isAfter(Instant.now())) throw new BillingProblem(503);
            var recovered=stripe.checkout(closure.attempt(),closure.expires().minusSeconds(300).getEpochSecond());
            session=recovered.id();
            jdbc.update("UPDATE billing_accounts SET checkout_session_id=? WHERE account_id=? AND checkout_id=? AND deletion_requested",session,account,closure.attempt());
        }
        var state=stripe.deletionCheckoutState(session,closure.attempt());
        if (state.status().equals("open")) {
            stripe.expireCheckout(session);
            state=stripe.deletionCheckoutState(session,closure.attempt());
        }
        if (state.status().equals("complete")) stripe.cancelImmediately(state.subscriptionId(),closure.attempt());
        else if (!state.status().equals("expired")) throw new BillingProblem(503);
        jdbc.update("UPDATE billing_accounts SET provider_closed_at=COALESCE(provider_closed_at,clock_timestamp()),checkout_url=NULL WHERE account_id=? AND checkout_id=? AND deletion_requested",account,closure.attempt());
    }

    private record Closure(UUID attempt,String session,String subscription,Instant expires,Instant reserved,boolean closed) { }
}
