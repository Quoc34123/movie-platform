package com.movieplatform.identity.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.identity.IdentityRuleViolation;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

import java.util.ArrayList;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class IdentityAccountsTests {
    static final String PASSWORD = "A-long-test-password-42";
    @Autowired IdentityAccounts accounts;
    @Autowired IdentityPasswords passwords;
    @Autowired JdbcTemplate jdbc;

    @BeforeEach
    void clean() {
        jdbc.execute("TRUNCATE identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts");
    }

    @Test
    void viewerCreationNormalizesEmailAndAtomicallyCreatesProfileAndSafeAudit() {
        var id = accounts.createViewer("  Viewer@Example.COM ", PASSWORD, "  First profile  ");
        var row = jdbc.queryForMap("SELECT * FROM identity_accounts WHERE id = ?", id);
        assertThat(row.get("email")).isEqualTo("viewer@example.com");
        assertThat(row.get("role")).isEqualTo("VIEWER");
        assertThat(row.get("email_verified")).isEqualTo(false);
        var hash = (String) row.get("password_hash");
        assertThat(hash).startsWith("{bcrypt}$2a$12$").doesNotContain(PASSWORD);
        assertThat(passwords.matches(PASSWORD, hash)).isTrue();
        assertThat(passwords.matches("a-different-password", hash)).isFalse();
        assertThat(jdbc.queryForObject("SELECT name FROM identity_profiles WHERE account_id = ?", String.class, id))
                .isEqualTo("First profile");
        assertThat(jdbc.queryForObject("SELECT event FROM identity_audit_log WHERE account_id = ?", String.class, id))
                .isEqualTo("ACCOUNT_CREATED");
        assertThat(jdbc.queryForObject("SELECT row_to_json(a)::text FROM identity_audit_log a WHERE account_id = ?", String.class, id))
                .doesNotContain(PASSWORD, hash, "viewer@example.com");
    }

    @Test
    void samePasswordGetsDistinctSaltsAndDuplicateNeverReplacesExistingCredentials() {
        var first = accounts.createViewer("same@example.com", PASSWORD, "First");
        var second = accounts.createViewer("other@example.com", PASSWORD, "Other");
        String firstHash = hash(first);
        assertThat(hash(second)).isNotEqualTo(firstHash);
        assertThatThrownBy(() -> accounts.createViewer(" SAME@example.com ", "replacement-password", "Replacement"))
                .isInstanceOfSatisfying(IdentityRuleViolation.class,
                        e -> assertThat(e.reason()).isEqualTo(IdentityRuleViolation.Reason.DUPLICATE_EMAIL));
        assertThat(hash(first)).isEqualTo(firstHash);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_profiles WHERE account_id = ?", Integer.class, first)).isEqualTo(1);
    }

    @Test
    void rejectsInvalidEmailPasswordBytesAndUnicodeWithoutWritingAnything() {
        for (String email : new String[]{"", "missing-at", "ü@example.com", "a@" + "b".repeat(250) + ".com"}) {
            assertThatThrownBy(() -> accounts.createViewer(email, PASSWORD, "First"))
                    .isInstanceOf(IdentityRuleViolation.class).hasMessage("INVALID_INPUT");
        }
        for (String password : new String[]{"short", "x".repeat(73), "😀".repeat(19), "abcdefghijkl\u0000", "abcdefghijkl\uD800"}) {
            assertThatThrownBy(() -> accounts.createViewer("ok@example.com", password, "First"))
                    .isInstanceOf(IdentityRuleViolation.class).hasMessage("INVALID_INPUT");
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_accounts", Integer.class)).isZero();
        var id = accounts.createViewer("boundary@example.com", "😀".repeat(18), "Unicode");
        assertThat(passwords.matches("😀".repeat(18), hash(id))).isTrue();
    }

    @Test
    void firstProfileDatabaseFailureRollsBackAccountAndAudit() {
        jdbc.execute("ALTER TABLE identity_profiles ADD CONSTRAINT reject_test_name CHECK (name <> 'Reject insert')");
        try {
            assertThatThrownBy(() -> accounts.createViewer("rollback@example.com", PASSWORD, "Reject insert"))
                    .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
            assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_accounts", Integer.class)).isZero();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_audit_log", Integer.class)).isZero();
        } finally {
            jdbc.execute("ALTER TABLE identity_profiles DROP CONSTRAINT reject_test_name");
        }
    }

    @Test
    void competingRegistrationsCreateExactlyOneAccountProfileAndAudit() throws Exception {
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(4)) {
            var results = new ArrayList<Future<Boolean>>();
            for (int i = 0; i < 4; i++) results.add(executor.submit(() -> {
                start.await();
                try {
                    accounts.createViewer("race@example.com", PASSWORD, "First");
                    return true;
                } catch (IdentityRuleViolation failure) {
                    assertThat(failure.reason()).isEqualTo(IdentityRuleViolation.Reason.DUPLICATE_EMAIL);
                    return false;
                }
            }));
            start.countDown();
            int successes = 0;
            for (var result : results) if (result.get(30, TimeUnit.SECONDS)) successes++;
            assertThat(successes).isEqualTo(1);
        }
        for (String table : new String[]{"identity_accounts", "identity_profiles", "identity_audit_log"})
            assertThat(jdbc.queryForObject("SELECT count(*) FROM " + table, Integer.class)).isEqualTo(1);
    }

    @Test
    void databaseRejectsUnknownRolesAndOutOfRangeOrDuplicateSlots() {
        var id = accounts.createViewer("constraints@example.com", PASSWORD, "First");
        assertThatThrownBy(() -> jdbc.update("UPDATE identity_accounts SET role = 'SUPERUSER' WHERE id = ?", id))
                .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
        for (int slot : new int[]{0, 1, 4}) {
            assertThatThrownBy(() -> jdbc.update("INSERT INTO identity_profiles(id, account_id, slot, name) VALUES (?, ?, ?, 'Invalid')",
                    UUID.randomUUID(), id, slot)).isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
        }
    }

    private String hash(UUID id) {
        return jdbc.queryForObject("SELECT password_hash FROM identity_accounts WHERE id = ?", String.class, id);
    }
}
