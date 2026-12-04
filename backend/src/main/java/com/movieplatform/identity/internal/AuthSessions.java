package com.movieplatform.identity.internal;

import com.movieplatform.identity.IdentityRuleViolation;
import org.springframework.context.annotation.Lazy;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;

@Lazy
@Service
class AuthSessions {
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcTemplate jdbc;
    private final IdentityInput input;
    private final IdentityPasswords passwords;
    private final String dummyHash;
    private final TransactionTemplate transactions;

    AuthSessions(JdbcTemplate jdbc, IdentityInput input, IdentityPasswords passwords, PlatformTransactionManager manager) {
        this.jdbc = jdbc;
        this.input = input;
        this.passwords = passwords;
        this.dummyHash = passwords.encode("dummy-password-used-only-for-comparison");
        this.transactions = new TransactionTemplate(manager);
        this.transactions.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    SessionGrant login(String rawEmail, String password) {
        String email;
        try { email = input.email(rawEmail); }
        catch (IdentityRuleViolation invalid) { throw new AuthFailure(401); }
        var rows = jdbc.query("SELECT id, password_hash, role FROM identity_accounts WHERE email = ?",
                (rs, row) -> new Account(rs.getObject("id", UUID.class), rs.getString("password_hash"), rs.getString("role")), email);
        Account account = rows.isEmpty() ? null : rows.getFirst();
        boolean matches = passwords.matches(password, account == null ? dummyHash : account.hash());
        if (account == null || !matches) throw new AuthFailure(401);
        return require(transactions.execute(status -> {
            if (!lock(account.id())) return null;
            String currentHash = jdbc.queryForObject("SELECT password_hash FROM identity_accounts WHERE id = ?", String.class, account.id());
            if (!account.hash().equals(currentHash)) return null;
            UUID id = UUID.randomUUID();
            Instant expiry = Instant.now().truncatedTo(ChronoUnit.MICROS).plus(30, ChronoUnit.DAYS);
            jdbc.update("INSERT INTO identity_sessions (id, account_id, expires_at) VALUES (?, ?, ?)", id, account.id(), Timestamp.from(expiry));
            return grant(account.id(), id, account.role(), expiry);
        }));
    }

    SessionGrant refresh(String raw) {
        TokenRef ref = find(raw);
        if (ref == null) throw new AuthFailure(401);
        // Failure is raised AFTER the transaction commits so replay cannot roll back revocation.
        return require(transactions.execute(status -> {
            if (!lock(ref.accountId())) return null;
            var rows = jdbc.query("""
                    SELECT t.used_at, s.revoked_at, s.expires_at, a.role FROM identity_refresh_tokens t
                    JOIN identity_sessions s ON s.id = t.session_id JOIN identity_accounts a ON a.id = s.account_id
                    WHERE t.token_hash = ? FOR UPDATE OF t, s
                    """, (rs, row) -> new TokenState(rs.getTimestamp("used_at") != null, rs.getTimestamp("revoked_at") != null,
                            rs.getTimestamp("expires_at").toInstant(), rs.getString("role")), hash(raw));
            if (rows.isEmpty()) return null;
            var state = rows.getFirst();
            if (state.revoked()) return null;
            if (state.used()) { revoke(ref.sessionId()); return null; }
            if (!state.expiry().isAfter(Instant.now())) return null;
            jdbc.update("UPDATE identity_refresh_tokens SET used_at = CURRENT_TIMESTAMP WHERE token_hash = ?", hash(raw));
            return grant(ref.accountId(), ref.sessionId(), state.role(), state.expiry());
        }));
    }

    void logout(String raw) {
        TokenRef ref = find(raw);
        if (ref != null) transactions.executeWithoutResult(status -> { if (lock(ref.accountId())) revoke(ref.sessionId()); });
    }

    void logoutAll(UUID accountId) {
        transactions.executeWithoutResult(status -> {
            if (lock(accountId)) jdbc.update("UPDATE identity_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE account_id = ?", accountId);
        });
    }

    boolean isActive(UUID accountId, UUID sessionId, String role) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM identity_sessions s JOIN identity_accounts a ON a.id = s.account_id
                WHERE s.id = ? AND s.account_id = ? AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP AND a.role = ?)
                """, Boolean.class, sessionId, accountId, role));
    }

    private boolean lock(UUID accountId) {
        return accountId != null && !jdbc.queryForList("SELECT id FROM identity_accounts WHERE id = ? FOR UPDATE", UUID.class, accountId).isEmpty();
    }

    private void revoke(UUID sessionId) {
        jdbc.update("UPDATE identity_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE id = ?", sessionId);
    }

    private TokenRef find(String raw) {
        if (raw == null || !raw.matches("[A-Za-z0-9_-]{43}")) return null;
        var rows = jdbc.query("""
                SELECT s.id, s.account_id FROM identity_refresh_tokens t JOIN identity_sessions s ON s.id = t.session_id
                WHERE t.token_hash = ?
                """, (rs, row) -> new TokenRef(rs.getObject("account_id", UUID.class), rs.getObject("id", UUID.class)), hash(raw));
        return rows.isEmpty() ? null : rows.getFirst();
    }

    private SessionGrant grant(UUID accountId, UUID sessionId, String role, Instant expiry) {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String raw = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        jdbc.update("INSERT INTO identity_refresh_tokens (token_hash, session_id) VALUES (?, ?)", hash(raw), sessionId);
        return new SessionGrant(accountId, sessionId, role, raw, expiry);
    }

    private static String hash(String raw) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.US_ASCII))); }
        catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException("SHA-256 unavailable"); }
    }
    private static SessionGrant require(SessionGrant grant) { if (grant == null) throw new AuthFailure(401); return grant; }
    private record TokenRef(UUID accountId, UUID sessionId) { }
    private record TokenState(boolean used, boolean revoked, Instant expiry, String role) { }
    private record Account(UUID id, String hash, String role) {
        @Override public String toString() { return "Account[redacted]"; }
    }
}
