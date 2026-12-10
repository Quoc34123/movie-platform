package com.movieplatform.identity.internal;

import com.movieplatform.identity.IdentityProfiles;
import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.identity.Profile;
import com.movieplatform.identity.ProfileDeleted;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

import static com.movieplatform.identity.IdentityRuleViolation.Reason.*;

@Service
@Transactional
class JdbcIdentityProfiles implements IdentityProfiles {
    private final JdbcTemplate jdbc;
    private final ApplicationEventPublisher events;

    JdbcIdentityProfiles(JdbcTemplate jdbc, ApplicationEventPublisher events) { this.jdbc = jdbc; this.events = events; }

    @Override
    @Transactional(propagation = Propagation.MANDATORY)
    public void lockOwned(UUID accountId, UUID profileId) {
        lockAccount(accountId);
        requireOwnedProfile(accountId, profileId);
    }

    @Override
    public List<Profile> list(UUID accountId) {
        lockAccount(accountId);
        return jdbc.query("SELECT id, name FROM identity_profiles WHERE account_id = ? ORDER BY slot",
                (rs, row) -> new Profile(rs.getObject("id", UUID.class), rs.getString("name")), accountId);
    }

    @Override
    public Profile create(UUID accountId, String rawName) {
        String name = IdentityInput.name(rawName);
        lockAccount(accountId);
        var slots = jdbc.queryForList("""
                SELECT candidate FROM generate_series(1, 3) AS candidate
                WHERE NOT EXISTS (SELECT 1 FROM identity_profiles WHERE account_id = ? AND slot = candidate)
                ORDER BY candidate LIMIT 1
                """, Integer.class, accountId);
        if (slots.isEmpty()) throw new IdentityRuleViolation(PROFILE_LIMIT);
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO identity_profiles (id, account_id, slot, name) VALUES (?, ?, ?, ?)",
                id, accountId, slots.getFirst(), name);
        audit(accountId, id, "PROFILE_CREATED");
        return new Profile(id, name);
    }

    @Override
    public Profile rename(UUID accountId, UUID profileId, String rawName) {
        String name = IdentityInput.name(rawName);
        lockAccount(accountId);
        requireOwnedProfile(accountId, profileId);
        jdbc.update("UPDATE identity_profiles SET name = ? WHERE id = ? AND account_id = ?", name, profileId, accountId);
        audit(accountId, profileId, "PROFILE_RENAMED");
        return new Profile(profileId, name);
    }

    @Override
    public void delete(UUID accountId, UUID profileId) {
        lockAccount(accountId);
        requireOwnedProfile(accountId, profileId);
        int count = jdbc.queryForObject("SELECT count(*) FROM identity_profiles WHERE account_id = ?", Integer.class, accountId);
        if (count <= 1) throw new IdentityRuleViolation(LAST_PROFILE);
        jdbc.update("DELETE FROM identity_profiles WHERE id = ? AND account_id = ?", profileId, accountId);
        audit(accountId, profileId, "PROFILE_DELETED");
        events.publishEvent(new ProfileDeleted(profileId));
    }

    private void lockAccount(UUID accountId) {
        if (accountId == null || jdbc.queryForList("SELECT id FROM identity_accounts WHERE id = ? FOR UPDATE",
                UUID.class, accountId).isEmpty()) throw new IdentityRuleViolation(ACCOUNT_NOT_FOUND);
    }

    private void requireOwnedProfile(UUID accountId, UUID profileId) {
        if (profileId == null || jdbc.queryForList("SELECT id FROM identity_profiles WHERE id = ? AND account_id = ?",
                UUID.class, profileId, accountId).isEmpty()) throw new IdentityRuleViolation(PROFILE_NOT_FOUND);
    }

    private void audit(UUID accountId, UUID profileId, String event) {
        jdbc.update("INSERT INTO identity_audit_log (id, account_id, profile_id, event) VALUES (?, ?, ?, ?)",
                UUID.randomUUID(), accountId, profileId, event);
    }
}
