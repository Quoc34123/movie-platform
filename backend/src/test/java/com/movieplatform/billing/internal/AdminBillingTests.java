package com.movieplatform.billing.internal;

import com.movieplatform.TestcontainersConfiguration;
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
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import java.util.UUID;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties="movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production")
@ActiveProfiles("api") @AutoConfigureMockMvc @Import(TestcontainersConfiguration.class)
class AdminBillingTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired com.movieplatform.identity.AccountReporting reporting;
    @MockitoBean StripeClient stripe;
    UUID account;
    @BeforeEach void fixture() {
        jdbc.execute("TRUNCATE billing_accounts");
        account=UUID.randomUUID();
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,created_at) VALUES (?,?,'unused','VIEWER','2026-01-02T10:00:00Z')", account,account+"@example.test");
        jdbc.update("INSERT INTO billing_accounts(account_id,checkout_id,checkout_expires_at,subscription_id,status,period_end,checkout_reserved_at) VALUES (?,?,now()-interval '1 day','sub_fixture','active',now()+interval '1 day','2026-01-02T23:59:59Z')",account,UUID.randomUUID());
    }
    private org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.JwtRequestPostProcessor admin() {
        return jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
    }
    @Test void administratorReadsArePrivateAndSafe() throws Exception {
        for (String path : new String[]{"plans","subscriptions","subscriptions/"+account,"checkouts","checkouts/"+account,"analytics"}) {
            mvc.perform(get("/api/v1/admin/billing/"+path)).andExpect(status().isUnauthorized());
            mvc.perform(get("/api/v1/admin/billing/"+path).with(jwt())).andExpect(status().isForbidden());
            mvc.perform(get("/api/v1/admin/billing/"+path).with(admin())).andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"));
        }
        mvc.perform(get("/api/v1/admin/billing/checkouts/"+account).with(admin()))
            .andExpect(jsonPath("$.amountMinor").isEmpty()).andExpect(jsonPath("$.paymentStatus").isEmpty())
            .andExpect(jsonPath("$.paymentMethod").isEmpty()).andExpect(jsonPath("$.currency").isEmpty())
            .andExpect(jsonPath("$.checkoutUrl").doesNotExist());
        verify(stripe).configured();
        verifyNoMoreInteractions(stripe);
    }
    @Test void boundsAndRawStatusAreValidated() throws Exception {
        for(String query:new String[]{"limit=0","limit=51","before="+UUID.randomUUID(),"q="+"a".repeat(101),"status=paid"})
            mvc.perform(get("/api/v1/admin/billing/subscriptions?"+query).with(admin())).andExpect(status().isBadRequest());
        for(String query:new String[]{"from=2026-02-30","from=2026-02-02&to=2026-01-01","from=2024-01-01&to=2026-01-01"})
            mvc.perform(get("/api/v1/admin/billing/analytics?"+query).with(admin())).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/admin/billing/subscriptions?q=%25").with(admin())).andExpect(jsonPath("$.items.length()").value(0));
        for(String state:new String[]{"free","active","trialing","past_due","unpaid","canceled","incomplete","incomplete_expired","paused","unsupported"}) {
            jdbc.update("UPDATE billing_accounts SET status=? WHERE account_id=?",state,account);
            mvc.perform(get("/api/v1/admin/billing/subscriptions?status="+state).with(admin())).andExpect(jsonPath("$.items[0].status").value(state));
        }
        org.assertj.core.api.Assertions.assertThatThrownBy(()->reporting.customers(java.util.Collections.nCopies(51,account))).isInstanceOf(IllegalArgumentException.class);
        mvc.perform(get("/api/v1/admin/billing/subscriptions/"+UUID.randomUUID()).with(admin())).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/admin/billing/checkouts/"+UUID.randomUUID()).with(admin())).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/admin/billing/checkouts?from=2026-02-02&to=2026-01-01").with(admin())).andExpect(status().isBadRequest());
    }
    @Test void premiumMatchesExistingPolicyAndCheckoutDatesAreUtc() throws Exception {
        mvc.perform(get("/api/v1/admin/billing/subscriptions/"+account).with(admin())).andExpect(jsonPath("$.premium").value(true));
        jdbc.update("UPDATE billing_accounts SET status='trialing' WHERE account_id=?",account);
        mvc.perform(get("/api/v1/admin/billing/subscriptions/"+account).with(admin())).andExpect(jsonPath("$.premium").value(false));
        mvc.perform(get("/api/v1/admin/billing/plans").with(admin())).andExpect(jsonPath("$.plans[0].activeSubscribers").isEmpty()).andExpect(jsonPath("$.plans[1].activeSubscribers").value(0));
        mvc.perform(get("/api/v1/admin/billing/checkouts?from=2026-01-02&to=2026-01-02").with(admin())).andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/admin/billing/checkouts?from=2026-01-03").with(admin())).andExpect(jsonPath("$.items.length()").value(0));
        jdbc.update("UPDATE billing_accounts SET deletion_requested=true WHERE account_id=?",account);
        mvc.perform(get("/api/v1/admin/billing/subscriptions/"+account).with(admin())).andExpect(status().isNotFound());
    }
    @Test void keysetsAndCurrentCountsUseOnlyRetainedFacts() throws Exception {
        UUID other=UUID.randomUUID();
        jdbc.update("INSERT INTO billing_accounts(account_id,checkout_id,checkout_expires_at,subscription_id,status,period_end,cancel_at_period_end,cancellation_pending,updated_at,checkout_reserved_at) SELECT ?,?,checkout_expires_at,'sub_other','trialing',period_end,true,true,updated_at,checkout_reserved_at FROM billing_accounts WHERE account_id=?",other,UUID.randomUUID(),account);
        // PostgreSQL compares UUID bytes unsigned, unlike UUID.compareTo.
        UUID high=account.toString().compareTo(other.toString())>0?account:other;
        UUID low=high.equals(account)?other:account;
        mvc.perform(get("/api/v1/admin/billing/checkouts/"+other).with(admin())).andExpect(jsonPath("$.customer").isEmpty());
        for(String resource:new String[]{"subscriptions","checkouts"}) {
            mvc.perform(get("/api/v1/admin/billing/"+resource+"?limit=1").with(admin()))
                .andExpect(jsonPath("$.items[0].accountId").value(high.toString())).andExpect(jsonPath("$.nextCursor").value(high.toString()));
            mvc.perform(get("/api/v1/admin/billing/"+resource+"?limit=1&before="+high).with(admin()))
                .andExpect(jsonPath("$.items[0].accountId").value(low.toString())).andExpect(jsonPath("$.nextCursor").isEmpty());
        }
        long retained=jdbc.queryForObject("SELECT count(*) FROM identity_accounts WHERE created_at>='2026-01-02T00:00:00Z' AND created_at<'2026-01-03T00:00:00Z'",Long.class);
        mvc.perform(get("/api/v1/admin/billing/analytics?from=2026-01-02&to=2026-01-03").with(admin()))
            .andExpect(jsonPath("$.registrations.total").value(retained)).andExpect(jsonPath("$.registrations.daily[0].count").value(retained))
            .andExpect(jsonPath("$.registrations.daily[1].count").value(0))
            .andExpect(jsonPath("$.subscriptions.activeSubscribers").value(1)).andExpect(jsonPath("$.subscriptions.scheduledCancellations").value(1))
            .andExpect(jsonPath("$.subscriptions.cancellationRequests").value(1));
        jdbc.update("UPDATE billing_accounts SET period_end=now()-interval '1 second' WHERE account_id=?",account);
        mvc.perform(get("/api/v1/admin/billing/subscriptions/"+account).with(admin())).andExpect(jsonPath("$.premium").value(false));
        mvc.perform(get("/api/v1/admin/billing/analytics?from=2026-01-01&to=2026-12-31").with(admin())).andExpect(status().isOk());
        verifyNoInteractions(stripe);
    }
}
