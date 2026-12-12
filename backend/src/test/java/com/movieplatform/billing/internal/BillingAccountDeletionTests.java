package com.movieplatform.billing.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.identity.AccountDeletionRequested;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production",
        "movie.identity.cookie-secure=false","movie.billing.price=price_fixture","movie.billing.webhook-secret=whsec_public_fixture"})
@ActiveProfiles("api") @AutoConfigureMockMvc @Import(TestcontainersConfiguration.class)
class BillingAccountDeletionTests {
    @Autowired BillingAccountDeletion deletion;
    @Autowired Billing billing;
    @Autowired JdbcTemplate jdbc;
    @Autowired ApplicationEventPublisher events;
    @Autowired PlatformTransactionManager transactions;
    @MockitoBean StripeClient stripe;
    UUID account,attempt;
    @BeforeEach void fixture() {
        jdbc.execute("TRUNCATE billing_events,billing_accounts,platform_jobs");
        account=UUID.randomUUID(); attempt=UUID.randomUUID();
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,'unused','VIEWER',true)",account,account+"@example.test");
        jdbc.update("INSERT INTO billing_accounts(account_id,checkout_id,checkout_session_id,checkout_url,checkout_expires_at,status,period_end,subscription_id) VALUES (?,?,'cs_test_delete','https://checkout.stripe.com/delete',CURRENT_TIMESTAMP+INTERVAL '1 hour','active',CURRENT_TIMESTAMP+INTERVAL '1 day','sub_known')",account,attempt);
        when(stripe.configured()).thenReturn(true);
    }
    @Test void knownSubscriptionAndOpenCheckoutCloseBeforeTombstoneIsMarkedComplete() {
        tombstone();
        when(stripe.deletionCheckoutState("cs_test_delete",attempt)).thenReturn(new StripeCheckoutState("open",""),new StripeCheckoutState("expired",""));
        deletion.erase(account); deletion.erase(account);
        assertClosed(true); assertThat(billing.hasPremium(account)).isFalse();
        verify(stripe,times(1)).cancelImmediately("sub_known",attempt);
        verify(stripe,times(1)).expireCheckout("cs_test_delete");
    }
    @Test void completedCheckoutAlsoCancelsItsDifferentDiscoveredSubscription() {
        tombstone();
        when(stripe.deletionCheckoutState("cs_test_delete",attempt)).thenReturn(new StripeCheckoutState("complete","sub_discovered"));
        deletion.erase(account); assertClosed(true);
        verify(stripe).cancelImmediately("sub_known",attempt); verify(stripe).cancelImmediately("sub_discovered",attempt);
    }
    @Test void ambiguousCheckoutReplaysOriginalAttemptAndExactExpiryThenRetainsRecoveredReference() {
        jdbc.update("UPDATE billing_accounts SET checkout_session_id=NULL,subscription_id=NULL WHERE account_id=?",account); tombstone();
        long expires=jdbc.queryForObject("SELECT checkout_expires_at FROM billing_accounts WHERE account_id=?",java.sql.Timestamp.class,account).toInstant().minusSeconds(300).getEpochSecond();
        when(stripe.checkout(attempt,expires)).thenReturn(new StripeCheckout("cs_test_recovered","https://checkout.stripe.com/recovered"));
        when(stripe.deletionCheckoutState("cs_test_recovered",attempt)).thenReturn(new StripeCheckoutState("expired",""));
        deletion.erase(account); assertClosed(true);
        assertThat(jdbc.queryForObject("SELECT checkout_session_id FROM billing_accounts WHERE account_id=?",String.class,account)).isEqualTo("cs_test_recovered");
        assertThat(jdbc.queryForObject("SELECT checkout_id FROM billing_accounts WHERE account_id=?",UUID.class,account)).isEqualTo(attempt);
        assertThat(jdbc.queryForObject("SELECT checkout_url FROM billing_accounts WHERE account_id=?",String.class,account)).isNull();
    }
    @Test void oldAmbiguousAttemptCancelsKnownServiceButRemainsPendingWithoutCreatingNewCheckout() {
        jdbc.update("UPDATE billing_accounts SET checkout_session_id=NULL,checkout_reserved_at=CURRENT_TIMESTAMP-INTERVAL '24 hours' WHERE account_id=?",account); tombstone();
        assertThatThrownBy(()->deletion.erase(account)).isInstanceOfSatisfying(BillingProblem.class,failure->assertThat(failure.status()).isEqualTo(503));
        assertClosed(false); assertThat(billing.hasPremium(account)).isFalse();
        verify(stripe).cancelImmediately("sub_known",attempt); verify(stripe,never()).checkout(any(),anyLong());
    }
    @Test void providerFailureCannotRestoreAccessAndRetryCompletesTheSameTombstone() {
        tombstone();
        doThrow(new BillingProblem(503)).doNothing().when(stripe).cancelImmediately("sub_known",attempt);
        when(stripe.deletionCheckoutState("cs_test_delete",attempt)).thenReturn(new StripeCheckoutState("expired",""));
        assertThatThrownBy(()->deletion.erase(account)).isInstanceOf(BillingProblem.class);
        assertClosed(false); assertThat(billing.hasPremium(account)).isFalse();
        deletion.erase(account); assertClosed(true);
    }
    @Test void lateActiveWebhookCannotGrantDeletedAccountPremiumOrMutateTombstone() {
        tombstone();
        String event="evt_"+UUID.randomUUID(); jdbc.update("INSERT INTO billing_events(id,subscription_id) VALUES (?,'sub_known')",event);
        when(stripe.subscription("sub_known")).thenReturn(new StripeSubscription("sub_known",attempt,"active",Instant.now().plusSeconds(86400),false));
        var before=jdbc.queryForMap("SELECT * FROM billing_accounts WHERE account_id=?",account);
        billing.sync(event); billing.cancel(account); billing.performCancellation(account);
        assertThat(billing.hasPremium(account)).isFalse();
        assertThat(jdbc.queryForMap("SELECT * FROM billing_accounts WHERE account_id=?",account)).isEqualTo(before);
        assertThatThrownBy(()->billing.checkout(account)).isInstanceOfSatisfying(BillingProblem.class,failure->assertThat(failure.status()).isEqualTo(403));
    }
    @Test void expiredUnknownNormalCheckoutCannotReplaceAmbiguousAttempt() {
        jdbc.update("UPDATE billing_accounts SET checkout_session_id=NULL,subscription_id=NULL,checkout_url=NULL,status='free',checkout_expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE account_id=?",account);
        assertThatThrownBy(()->billing.checkout(account)).isInstanceOfSatisfying(BillingProblem.class,failure->assertThat(failure.status()).isEqualTo(503));
        assertThat(jdbc.queryForObject("SELECT checkout_id FROM billing_accounts WHERE account_id=?",UUID.class,account)).isEqualTo(attempt);
        verify(stripe,never()).checkout(any(),anyLong());
    }
    @Test void remoteCheckoutReturningAfterDeletionRetainsReferenceButNeverPublishesHostedUrl() throws Exception {
        jdbc.update("UPDATE billing_accounts SET checkout_session_id=NULL,subscription_id=NULL,checkout_url=NULL,status='free' WHERE account_id=?",account);
        var entered=new CountDownLatch(1); var release=new CountDownLatch(1);
        when(stripe.checkout(eq(attempt),anyLong())).thenAnswer(call->{ entered.countDown(); assertThat(release.await(10,TimeUnit.SECONDS)).isTrue(); return new StripeCheckout("cs_test_racing","https://checkout.stripe.com/racing"); });
        try(var pool=Executors.newSingleThreadExecutor()) {
            var checkout=pool.submit(()->billing.checkout(account));
            try { assertThat(entered.await(10,TimeUnit.SECONDS)).isTrue(); tombstone(); }
            finally { release.countDown(); }
            assertThatThrownBy(()->checkout.get(10,TimeUnit.SECONDS)).hasCauseInstanceOf(BillingProblem.class);
        }
        assertThat(jdbc.queryForObject("SELECT checkout_session_id FROM billing_accounts WHERE account_id=?",String.class,account)).isEqualTo("cs_test_racing");
        assertThat(jdbc.queryForObject("SELECT checkout_url FROM billing_accounts WHERE account_id=?",String.class,account)).isNull();
        assertThat(billing.hasPremium(account)).isFalse(); assertClosed(false);
    }
    void tombstone() { new TransactionTemplate(transactions).executeWithoutResult(tx->events.publishEvent(new AccountDeletionRequested(account))); }
    void assertClosed(boolean expected) {
        assertThat(jdbc.queryForObject("SELECT provider_closed_at IS NOT NULL FROM billing_accounts WHERE account_id=?",Boolean.class,account)).isEqualTo(expected);
    }
}
