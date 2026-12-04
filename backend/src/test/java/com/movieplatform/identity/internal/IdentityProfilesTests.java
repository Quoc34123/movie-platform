package com.movieplatform.identity.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.identity.IdentityProfiles;
import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.identity.Profile;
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
import static com.movieplatform.identity.IdentityRuleViolation.Reason.*;

@SpringBootTest
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class IdentityProfilesTests {
    @Autowired IdentityAccounts accounts;
    @Autowired IdentityProfiles profiles;
    @Autowired JdbcTemplate jdbc;
    UUID owner;

    @BeforeEach
    void clean() {
        jdbc.execute("TRUNCATE identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts");
        owner = accounts.createViewer("owner@example.com", IdentityAccountsTests.PASSWORD, "First");
    }

    @Test
    void ownedCrudReturnsTrimmedNamesAndRetainsOneProfile() {
        var added = profiles.create(owner, "  Cinema  ");
        assertThat(added.name()).isEqualTo("Cinema");
        assertThat(profiles.list(owner)).contains(added).hasSize(2);
        var renamed = profiles.rename(owner, added.id(), "Family");
        assertThat(renamed).isEqualTo(new Profile(added.id(), "Family"));
        profiles.delete(owner, added.id());
        assertThat(profiles.list(owner)).hasSize(1);
        assertThat(jdbc.queryForList("SELECT event FROM identity_audit_log WHERE account_id = ?", String.class, owner))
                .containsExactlyInAnyOrder("ACCOUNT_CREATED", "PROFILE_CREATED", "PROFILE_RENAMED", "PROFILE_DELETED");
        violation(() -> profiles.delete(owner, profiles.list(owner).getFirst().id()), LAST_PROFILE);
        assertThat(profiles.list(owner)).hasSize(1);
    }

    @Test
    void foreignAndMissingProfilesCannotBeReadOrMutated() {
        var other = accounts.createViewer("other@example.com", IdentityAccountsTests.PASSWORD, "Private");
        var foreign = profiles.list(other).getFirst();
        violation(() -> profiles.rename(owner, foreign.id(), "Stolen"), PROFILE_NOT_FOUND);
        violation(() -> profiles.delete(owner, foreign.id()), PROFILE_NOT_FOUND);
        violation(() -> profiles.rename(owner, UUID.randomUUID(), "Missing"), PROFILE_NOT_FOUND);
        violation(() -> profiles.delete(owner, UUID.randomUUID()), PROFILE_NOT_FOUND);
        assertThat(profiles.list(owner)).extracting(Profile::name).containsExactly("First");
        assertThat(profiles.list(other)).containsExactly(foreign);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_audit_log", Integer.class)).isEqualTo(2);
    }

    @Test
    void missingOrNullAccountCannotUseAnyOperation() {
        for (UUID missing : new UUID[]{UUID.randomUUID(), null}) {
            violation(() -> profiles.list(missing), ACCOUNT_NOT_FOUND);
            violation(() -> profiles.create(missing, "Name"), ACCOUNT_NOT_FOUND);
            violation(() -> profiles.rename(missing, UUID.randomUUID(), "Name"), ACCOUNT_NOT_FOUND);
            violation(() -> profiles.delete(missing, UUID.randomUUID()), ACCOUNT_NOT_FOUND);
        }
    }

    @Test
    void validatesUnicodeNamesAndNeverWritesRejectedMutations() {
        var existing = profiles.list(owner).getFirst();
        for (String name : new String[]{null, "", "  ", "😀".repeat(51), "bad\nname", "name\uD800"}) {
            violation(() -> profiles.create(owner, name), INVALID_INPUT);
            violation(() -> profiles.rename(owner, existing.id(), name), INVALID_INPUT);
        }
        var unicode = profiles.create(owner, "😀".repeat(50));
        assertThat(profiles.list(owner)).contains(unicode).hasSize(2);
    }

    @Test
    void tenConcurrentCreatesFromTwoProfilesAllowExactlyOneSuccess() throws Exception {
        profiles.create(owner, "Second");
        assertThat(compete(10, () -> profiles.create(owner, "Concurrent"), PROFILE_LIMIT)).isEqualTo(1);
        assertThat(profiles.list(owner)).hasSize(3);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_audit_log WHERE event = 'PROFILE_CREATED'", Integer.class))
                .isEqualTo(2);
    }

    @Test
    void competingDeletesCannotRemoveTheLastProfile() throws Exception {
        profiles.create(owner, "Second");
        var ids = profiles.list(owner).stream().map(Profile::id).toList();
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var futures = new ArrayList<Future<Boolean>>();
            for (UUID id : ids) futures.add(executor.submit(() -> {
                start.await();
                try { profiles.delete(owner, id); return true; }
                catch (IdentityRuleViolation failure) {
                    assertThat(failure.reason()).isEqualTo(LAST_PROFILE);
                    return false;
                }
            }));
            start.countDown();
            int successes = 0;
            for (var future : futures) if (future.get(15, TimeUnit.SECONDS)) successes++;
            assertThat(successes).isEqualTo(1);
        }
        assertThat(profiles.list(owner)).hasSize(1);
    }

    @Test
    void deletingAnAccountCascadesItsProfilesAndAuditOnly() {
        var other = accounts.createViewer("other@example.com", IdentityAccountsTests.PASSWORD, "Private");
        jdbc.update("DELETE FROM identity_accounts WHERE id = ?", owner);
        violation(() -> profiles.list(owner), ACCOUNT_NOT_FOUND);
        assertThat(profiles.list(other)).hasSize(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_audit_log WHERE account_id = ?", Integer.class, owner)).isZero();
    }

    private int compete(int count, Runnable action, IdentityRuleViolation.Reason expectedFailure) throws Exception {
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(count)) {
            var futures = new ArrayList<Future<Boolean>>();
            for (int i = 0; i < count; i++) futures.add(executor.submit(() -> {
                start.await();
                try { action.run(); return true; }
                catch (IdentityRuleViolation failure) {
                    assertThat(failure.reason()).isEqualTo(expectedFailure);
                    return false;
                }
            }));
            start.countDown();
            int successes = 0;
            for (var future : futures) if (future.get(15, TimeUnit.SECONDS)) successes++;
            return successes;
        }
    }

    private void violation(Runnable action, IdentityRuleViolation.Reason reason) {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(IdentityRuleViolation.class,
                failure -> assertThat(failure.reason()).isEqualTo(reason));
    }
}
