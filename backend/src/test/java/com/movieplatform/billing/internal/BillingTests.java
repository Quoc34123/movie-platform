package com.movieplatform.billing.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.jobs.JobExecution;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import java.time.Instant;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production",
        "movie.identity.cookie-secure=false", "movie.billing.price=price_fixture", "movie.billing.webhook-secret=whsec_public_fixture"})
@ActiveProfiles("api") @AutoConfigureMockMvc @Import(TestcontainersConfiguration.class)
class BillingTests {
    @Autowired Billing billing;
    @Autowired BillingReceipts receipts;
    @Autowired BillingWebhooks webhooks;
    @Autowired JdbcTemplate jdbc;
    @Autowired MockMvc mvc;
    @Autowired org.springframework.transaction.PlatformTransactionManager transactions;
    @MockitoBean StripeClient stripe;
    UUID account;
    @BeforeEach void fixture() {
        jdbc.execute("TRUNCATE billing_events, billing_accounts, platform_jobs");
        account=UUID.randomUUID();
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,'unused','VIEWER',true)",account,account+"@example.test");
        when(stripe.configured()).thenReturn(true);
        doReturn(new StripeCheckout("cs_test_fixture","https://checkout.stripe.com/c/pay/cs_test_fixture")).when(stripe).checkout(any(),anyLong());
        when(stripe.checkoutState("cs_test_fixture")).thenReturn(new StripeCheckoutState("open",""));
    }
    @Test void checkoutStatusIsPrivateAndHasNoMadeUpReceiptForANewAccount() throws Exception {
        mvc.perform(get("/api/v1/billing/checkout/status")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/billing/checkout/status").with(jwt().jwt(j->j.subject(account.toString()))))
            .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
            .andExpect(jsonPath("$.status").value("none"))
            .andExpect(jsonPath("$.reference").isEmpty())
            .andExpect(jsonPath("$.totalMinor").isEmpty());
        verify(stripe,never()).checkout(any(),anyLong());
    }
    @Test void paymentReceiptUsesOnlyOwnedProviderAmountsAndNeverActivatesPremium() throws Exception {
        billing.checkout(account);
        when(stripe.payment("cs_test_fixture",attempt())).thenReturn(new StripePayment("complete","unpaid","usd",1000L,0L,0L,1000L));
        assertThat(receipts.latest(account).status()).isEqualTo("pending");
        when(stripe.payment("cs_test_fixture",attempt())).thenReturn(new StripePayment("complete","paid","vnd",271300L,0L,0L,271300L));
        var paid=receipts.latest(account);
        assertThat(paid.status()).isEqualTo("succeeded");
        assertThat(paid.totalMinor()).isEqualTo(271300L);
        assertThat(paid.currency()).isEqualTo("vnd");
        assertThat(paid.reference()).isEqualTo("cs_test_fixture");
        assertThat(paid.subscription().premium()).isFalse();
        UUID stranger=UUID.randomUUID();
        mvc.perform(get("/api/v1/billing/checkout/status?session=cs_test_fixture").with(jwt().jwt(j->j.subject(stranger.toString()))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("none"))
            .andExpect(jsonPath("$.reference").isEmpty());
        verify(stripe,times(2)).payment(anyString(),any());
        when(stripe.payment("cs_test_fixture",attempt())).thenReturn(new StripePayment("expired","unpaid","usd",1000L,0L,0L,1000L));
        assertThat(receipts.latest(account).status()).isEqualTo("expired");
    }
    @Test void paymentReadFailsClosedForProviderErrorsAndChangedReservation() {
        billing.checkout(account);
        when(stripe.payment("cs_test_fixture",attempt())).thenThrow(new BillingProblem(503));
        assertThatThrownBy(()->receipts.latest(account)).isInstanceOfSatisfying(BillingProblem.class,e->assertThat(e.status()).isEqualTo(503));
        doAnswer(invocation->{
            jdbc.update("UPDATE billing_accounts SET checkout_id=? WHERE account_id=?",UUID.randomUUID(),account);
            return new StripePayment("complete","paid","usd",1000L,0L,0L,1000L);
        }).when(stripe).payment(eq("cs_test_fixture"),eq(attempt()));
        assertThatThrownBy(()->receipts.latest(account)).isInstanceOfSatisfying(BillingProblem.class,e->assertThat(e.status()).isEqualTo(409));
        assertThat(billing.subscription(account).premium()).isFalse();
    }
    @Test void incompleteReservationAndDeletionDoNotMakeUpACompletedPayment() {
        billing.checkout(account);
        jdbc.update("UPDATE billing_accounts SET checkout_session_id=NULL WHERE account_id=?",account);
        assertThat(receipts.latest(account).status()).isEqualTo("pending");
        verify(stripe,never()).payment(anyString(),any());
        jdbc.update("UPDATE billing_accounts SET deletion_requested=true WHERE account_id=?",account);
        assertThatThrownBy(()->receipts.latest(account)).isInstanceOfSatisfying(BillingProblem.class,e->assertThat(e.status()).isEqualTo(409));
    }
    @Test void publicCatalogDescribesOnlyTheEnforcedSandboxPolicy() throws Exception {
        mvc.perform(get("/api/v1/billing/plans"))
            .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
            .andExpect(jsonPath("$.sandbox").value(true))
            .andExpect(jsonPath("$.plan").value("Premium - USD 10.00 / month (test)"))
            .andExpect(jsonPath("$.plans.length()").value(2))
            .andExpect(jsonPath("$.plans[0].id").value("free"))
            .andExpect(jsonPath("$.plans[0].fullFilmPlayback").value(false))
            .andExpect(jsonPath("$.plans[1].amountMinor").value(BillingCatalog.PREMIUM_AMOUNT))
            .andExpect(jsonPath("$.plans[1].currency").value(BillingCatalog.CURRENCY))
            .andExpect(jsonPath("$.plans[1].interval").value(BillingCatalog.INTERVAL))
            .andExpect(jsonPath("$.plans[1].simultaneousStreams").value(2))
            .andExpect(jsonPath("$.plans[1].fullFilmPlayback").value(true));
    }
    @Test void checkoutReusesDurableAttemptAndUnverifiedAccountsCannotCheckout() {
        var first=billing.checkout(account);
        assertThat(billing.checkout(account)).isEqualTo(first);
        verify(stripe,times(1)).checkout(any(),anyLong());
        var expiry=org.mockito.ArgumentCaptor.forClass(Long.class);
        verify(stripe).checkout(any(),expiry.capture());
        assertThat(expiry.getValue()).as("Leave room for provider latency above Stripe's 30-minute creation minimum")
                .isGreaterThanOrEqualTo(Instant.now().plusSeconds(3500).getEpochSecond());
        jdbc.update("UPDATE identity_accounts SET email_verified=false WHERE id=?",account);
        assertThatThrownBy(()->billing.checkout(account)).isInstanceOfSatisfying(BillingProblem.class,e->assertThat(e.status()).isEqualTo(403));
    }
    @Test void providerFailureRetainsSameIdempotencyKey() {
        when(stripe.checkout(any(),anyLong())).thenThrow(new BillingProblem(503));
        assertThatThrownBy(()->billing.checkout(account)).isInstanceOf(BillingProblem.class);
        UUID attempt=attempt();
        doReturn(new StripeCheckout("cs_test_fixture","https://checkout.stripe.com/c/pay/cs_test_fixture")).when(stripe).checkout(any(),anyLong());
        billing.checkout(account);
        assertThat(attempt()).isEqualTo(attempt);
        assertThat(billing.subscription(account).premium()).isFalse();
    }
    @Test void durableDuplicateWebhookQueuesOnceAndCurrentProviderStateControlsAccess() throws Exception {
        billing.checkout(account);
        String body=event("evt_fixture","sub_fixture");
        webhooks.accept(body.getBytes(StandardCharsets.UTF_8),signature(body,Instant.now().getEpochSecond()));
        webhooks.accept(body.getBytes(StandardCharsets.UTF_8),signature(body,Instant.now().getEpochSecond()));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM billing_events",Integer.class)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs WHERE type='billing.sync'",Integer.class)).isEqualTo(1);
        when(stripe.subscription("sub_fixture")).thenReturn(remote("active",Instant.now().plusSeconds(1000),false));
        billing.sync("evt_fixture");
        assertThat(billing.subscription(account).premium()).isTrue();
        when(stripe.subscription("sub_fixture")).thenReturn(remote("past_due",Instant.now().plusSeconds(1000),false));
        billing.sync("evt_fixture");
        assertThat(billing.subscription(account).premium()).isFalse();
    }
    @Test void inboxAndJobRollbackTogetherAndAcknowledgementNeverCallsStripe() throws Exception {
        String body=event("evt_rollback","sub_fixture");
        String sig=signature(body,Instant.now().getEpochSecond());
        var tx=new org.springframework.transaction.support.TransactionTemplate(transactions);
        assertThatThrownBy(()->tx.executeWithoutResult(s->{ webhooks.accept(body.getBytes(StandardCharsets.UTF_8),sig); throw new IllegalStateException("rollback fixture"); })).isInstanceOf(IllegalStateException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM billing_events",Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs",Integer.class)).isZero();
        verifyNoInteractions(stripe);
    }
    @Test void terminalProviderStateResolvesCancellationWithoutAnInvalidUpdate() {
        billing.checkout(account); insertEvent("evt_terminal_cancel");
        when(stripe.subscription("sub_fixture")).thenReturn(remote("active",Instant.now().plusSeconds(1000),false));
        billing.sync("evt_terminal_cancel"); billing.cancel(account);
        when(stripe.subscription("sub_fixture")).thenReturn(remote("canceled",Instant.now().plusSeconds(1000),false));
        doThrow(new BillingProblem(503)).when(stripe).cancel("sub_fixture");
        billing.performCancellation(account);
        assertThat(billing.subscription(account).cancellationPending()).isFalse();
        verify(stripe,never()).cancel("sub_fixture");
    }
    @Test void cancellationIsDurableAndDoesNotRevokeThePaidPeriod() {
        billing.checkout(account);
        when(stripe.subscription("sub_fixture")).thenReturn(remote("active",Instant.now().plusSeconds(1000),false));
        insertEvent("evt_cancel"); billing.sync("evt_cancel");
        billing.cancel(account); billing.cancel(account);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs WHERE type='billing.cancel'",Integer.class)).isEqualTo(1);
        assertThat(billing.subscription(account).cancellationPending()).isTrue();
        when(stripe.subscription("sub_fixture")).thenReturn(remote("active",Instant.now().plusSeconds(1000),true));
        billing.performCancellation(account);
        assertThat(billing.subscription(account).cancelAtPeriodEnd()).isTrue();
        assertThat(billing.subscription(account).premium()).isTrue();
        jdbc.update("UPDATE billing_accounts SET period_end=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE account_id=?",account);
        assertThat(billing.subscription(account).premium()).isFalse();
    }
    @Test void wrongCheckoutBindingAndReplacedCheckoutCannotGrantAccess() {
        billing.checkout(account); insertEvent("evt_wrong");
        when(stripe.subscription("sub_fixture")).thenReturn(new StripeSubscription("sub_fixture",UUID.randomUUID(),"active",Instant.now().plusSeconds(1000),false));
        billing.sync("evt_wrong");
        assertThat(billing.subscription(account).premium()).isFalse();
    }
    @Test void expiredCompletedCheckoutIsReconciledBeforeOfferingAnotherSubscription() {
        billing.checkout(account);
        jdbc.update("UPDATE billing_accounts SET checkout_expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE account_id=?",account);
        when(stripe.checkoutState("cs_test_fixture")).thenReturn(new StripeCheckoutState("complete","sub_fixture"));
        when(stripe.subscription("sub_fixture")).thenReturn(remote("active",Instant.now().plusSeconds(1000),false));
        assertThatThrownBy(()->billing.checkout(account)).isInstanceOfSatisfying(BillingProblem.class,e->assertThat(e.status()).isEqualTo(409));
        verify(stripe,times(1)).checkout(any(),anyLong());
        assertThat(billing.subscription(account).premium()).isTrue();
    }
    @Test void terminalSubscriptionAllowsFreshCheckoutImmediately() {
        billing.checkout(account); UUID previous=attempt(); insertEvent("evt_terminal");
        when(stripe.subscription("sub_fixture")).thenReturn(remote("canceled",Instant.now().plusSeconds(1000),false));
        billing.sync("evt_terminal"); billing.checkout(account);
        assertThat(attempt()).isNotEqualTo(previous);
    }
    @Test void providerExpiredCheckoutBecomesFreshBeforeLocalReservationDeadline() {
        billing.checkout(account); UUID original=attempt();
        when(stripe.checkoutState("cs_test_fixture")).thenReturn(new StripeCheckoutState("expired",""));
        billing.checkout(account);
        assertThat(attempt()).isNotEqualTo(original);
        verify(stripe,times(2)).checkout(any(),anyLong());
    }
    @Test void supersededWorkerCannotPublishAnOlderSubscriptionSnapshot() throws Exception {
        billing.checkout(account); insertEvent("evt_race");
        var active=remote("active",Instant.now().plusSeconds(1000),false);
        var canceled=remote("canceled",Instant.now().plusSeconds(1000),false);
        var waiting=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        var calls=new java.util.concurrent.atomic.AtomicInteger();
        when(stripe.subscription("sub_fixture")).thenAnswer(invocation->{
            int call=calls.incrementAndGet();
            if (call==2) { waiting.countDown(); assertThat(release.await(10,java.util.concurrent.TimeUnit.SECONDS)).isTrue(); return active; }
            return call==1?active:canceled;
        });
        try (var pool=java.util.concurrent.Executors.newSingleThreadExecutor()) {
            var older=pool.submit(()->billing.sync("evt_race"));
            assertThat(waiting.await(10,java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            try { billing.sync("evt_race"); } finally { release.countDown(); }
            assertThatThrownBy(()->older.get()).hasCauseInstanceOf(BillingProblem.class);
        }
        assertThat(billing.subscription(account).status()).isEqualTo("canceled");
    }
    @Test void webhookRequiresFreshSignatureAndUnsafeAccountRequestsStillRequireCsrf() throws Exception {
        String body=event("evt_http","sub_fixture");
        mvc.perform(post("/api/v1/billing/webhooks/stripe").contentType("application/json").content(body)).andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/billing/webhooks/stripe").header("Stripe-Signature",signature(body,Instant.now().getEpochSecond()-301)).contentType("application/json").content(body)).andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/billing/webhooks/stripe").header("Stripe-Signature",signature(body,Instant.now().getEpochSecond())).contentType("application/json").content(body)).andExpect(status().isNoContent());
        mvc.perform(post("/api/v1/billing/checkout").header("Authorization","Bearer "+accessToken())).andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/billing/subscription")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/billing/subscription").with(jwt().jwt(j->j.subject(UUID.randomUUID().toString())))).andExpect(status().isOk()).andExpect(jsonPath("$.premium").value(false));
        String live=body.replace("false","true");
        mvc.perform(post("/api/v1/billing/webhooks/stripe").header("Stripe-Signature",signature(live,Instant.now().getEpochSecond())).contentType("application/json").content(live)).andExpect(status().isBadRequest());
    }
    private UUID attempt() { return jdbc.queryForObject("SELECT checkout_id FROM billing_accounts WHERE account_id=?",UUID.class,account); }
    private String accessToken() throws Exception {
        String password="BillingFixturePassword1!";
        jdbc.update("UPDATE identity_accounts SET password_hash=? WHERE id=?","{bcrypt}"+new org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder(4).encode(password),account);
        var csrf=mvc.perform(get("/api/v1/auth/csrf")).andReturn().getResponse();
        var json=tools.jackson.databind.json.JsonMapper.builder().build();
        String token=json.readTree(csrf.getContentAsString()).path("token").asText();
        var login=mvc.perform(post("/api/v1/auth/login").cookie(csrf.getCookies()).header("X-CSRF-TOKEN",token).contentType("application/json")
                .content("{\"email\":\""+account+"@example.test\",\"password\":\""+password+"\"}")).andExpect(status().isOk()).andReturn().getResponse();
        return json.readTree(login.getContentAsString()).path("accessToken").asText();
    }
    private StripeSubscription remote(String state,Instant end,boolean cancel) { return new StripeSubscription("sub_fixture",attempt(),state,end,cancel); }
    private void insertEvent(String id) { jdbc.update("INSERT INTO billing_events(id,subscription_id) VALUES (?,'sub_fixture')",id); }
    static String event(String id,String sub) { return "{\"id\":\""+id+"\",\"object\":\"event\",\"livemode\":false,\"type\":\"customer.subscription.updated\",\"data\":{\"object\":{\"id\":\""+sub+"\"}}}"; }
    static String signature(String body,long timestamp) throws Exception {
        Mac mac=Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec("whsec_public_fixture".getBytes(StandardCharsets.UTF_8),"HmacSHA256"));
        return "t="+timestamp+",v1="+HexFormat.of().formatHex(mac.doFinal((timestamp+"."+body).getBytes(StandardCharsets.UTF_8)));
    }
}
