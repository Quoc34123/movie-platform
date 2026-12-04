package com.movieplatform.identity.internal;

import com.movieplatform.TestcontainersConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class AuthSessionsTests {
    @Autowired IdentityAccounts accounts;
    @Autowired AuthSessions sessions;
    @Autowired JdbcTemplate jdbc;
    UUID account;

    @BeforeEach
    void clean() {
        jdbc.execute("TRUNCATE identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts");
        account = accounts.createViewer("viewer@example.com", IdentityAccountsTests.PASSWORD, "Viewer");
    }

    @Test
    void loginStoresOnlyRefreshHashAndUsesDatabaseRole() {
        var grant = login();
        assertThat(grant.accountId()).isEqualTo(account);
        assertThat(grant.role()).isEqualTo("VIEWER");
        assertThat(grant.refreshToken()).matches("[A-Za-z0-9_-]{43}");
        assertThat(grant.toString()).doesNotContain(grant.refreshToken());
        String row = jdbc.queryForObject("SELECT row_to_json(t)::text FROM identity_refresh_tokens t", String.class);
        assertThat(row).doesNotContain(grant.refreshToken());
        assertThat(jdbc.queryForObject("SELECT token_hash FROM identity_refresh_tokens", String.class)).matches("[a-f0-9]{64}");
        assertThat(sessions.isActive(account, grant.sessionId(), "VIEWER")).isTrue();
        assertThat(sessions.isActive(account, grant.sessionId(), "ADMIN")).isFalse();
    }

    @Test
    void invalidAndAbsentCredentialsShareTheSameFailureAndCreateNoSession() {
        for (String email : new String[]{"viewer@example.com", "absent@example.com", "invalid-email"}) {
            failure(() -> sessions.login(email, "a-wrong-password"));
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_sessions", Integer.class)).isZero();
    }

    @Test
    void rotationAndReuseCommitFamilyRevocationBeforeReturningFailure() {
        var first = login();
        var second = sessions.refresh(first.refreshToken());
        assertThat(second.refreshToken()).isNotEqualTo(first.refreshToken());
        assertThat(second.expiresAt()).isEqualTo(first.expiresAt());
        failure(() -> sessions.refresh(first.refreshToken()));
        assertThat(sessions.isActive(account, first.sessionId(), "VIEWER")).isFalse();
        failure(() -> sessions.refresh(second.refreshToken()));
        assertThat(jdbc.queryForObject("SELECT revoked_at IS NOT NULL FROM identity_sessions WHERE id = ?",
                Boolean.class, first.sessionId())).isTrue();
    }

    @Test
    void competingRefreshesRotateOnceAndThenRevokeTheFamily() throws Exception {
        var first = login();
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var a = executor.submit(() -> rotate(start, first.refreshToken()));
            var b = executor.submit(() -> rotate(start, first.refreshToken()));
            start.countDown();
            assertThat((a.get(15, TimeUnit.SECONDS) ? 1 : 0) + (b.get(15, TimeUnit.SECONDS) ? 1 : 0)).isEqualTo(1);
        }
        assertThat(sessions.isActive(account, first.sessionId(), "VIEWER")).isFalse();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_refresh_tokens", Integer.class)).isEqualTo(2);
    }

    @Test
    void expiryLogoutAndLogoutAllDenyFurtherUseWithoutTouchingAnotherAccount() {
        var first = login();
        var second = login();
        var otherId = accounts.createViewer("other@example.com", IdentityAccountsTests.PASSWORD, "Other");
        var other = sessions.login("other@example.com", IdentityAccountsTests.PASSWORD);
        sessions.logout(first.refreshToken());
        sessions.logout(null);
        sessions.logout("unknown");
        failure(() -> sessions.refresh(first.refreshToken()));
        assertThat(sessions.isActive(account, second.sessionId(), "VIEWER")).isTrue();
        sessions.logoutAll(account);
        assertThat(sessions.isActive(account, second.sessionId(), "VIEWER")).isFalse();
        assertThat(sessions.isActive(otherId, other.sessionId(), "VIEWER")).isTrue();
        jdbc.update("UPDATE identity_sessions SET expires_at = CURRENT_TIMESTAMP - interval '1 second' WHERE id = ?", other.sessionId());
        failure(() -> sessions.refresh(other.refreshToken()));
        assertThat(sessions.isActive(otherId, other.sessionId(), "VIEWER")).isFalse();
    }

    private SessionGrant login() { return sessions.login(" VIEWER@example.com ", IdentityAccountsTests.PASSWORD); }
    private boolean rotate(CountDownLatch start, String token) throws Exception {
        start.await();
        try { sessions.refresh(token); return true; }
        catch (AuthFailure failure) { assertThat(failure.status()).isEqualTo(401); return false; }
    }
    private void failure(Runnable action) {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(AuthFailure.class,
                failure -> assertThat(failure.status()).isEqualTo(401));
    }
}
