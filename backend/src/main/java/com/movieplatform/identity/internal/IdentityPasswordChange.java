package com.movieplatform.identity.internal;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.UUID;

@Service
class IdentityPasswordChange {
    private final JdbcTemplate jdbc;
    private final IdentityPasswords passwords;
    private final TransactionTemplate tx;

    IdentityPasswordChange(JdbcTemplate jdbc, IdentityPasswords passwords, PlatformTransactionManager manager) {
        this.jdbc = jdbc; this.passwords = passwords; this.tx = new TransactionTemplate(manager);
    }

    void change(UUID account, UUID session, String currentPassword, String newPassword) {
        IdentityInput.password(newPassword);
        if (newPassword.equals(currentPassword)) throw new AuthFailure(400);
        var hashes = jdbc.queryForList("SELECT password_hash FROM identity_accounts WHERE id = ?", String.class, account);
        if (hashes.isEmpty()) throw new AuthFailure(401);
        String compared = hashes.getFirst();
        if (!passwords.matches(currentPassword, compared)) throw new AuthFailure(400);
        // Keep expensive BCrypt work outside the account lock; recheck under that lock.
        String encoded = passwords.encode(newPassword);
        tx.executeWithoutResult(status -> {
            var locked = jdbc.queryForList("SELECT password_hash FROM identity_accounts WHERE id = ? FOR UPDATE", String.class, account);
            if (locked.isEmpty()) throw new AuthFailure(401);
            if (!compared.equals(locked.getFirst())) throw new AuthFailure(400);
            if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM identity_sessions WHERE id = ? AND account_id = ? AND revoked_at IS NULL AND expires_at > clock_timestamp())", Boolean.class, session, account))) throw new AuthFailure(401);
            jdbc.update("UPDATE identity_accounts SET password_hash = ? WHERE id = ?", encoded, account);
            jdbc.update("UPDATE identity_sessions SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE account_id = ?", account);
            jdbc.update("UPDATE identity_email_tokens SET used_at = COALESCE(used_at, CURRENT_TIMESTAMP) WHERE account_id = ?", account);
            jdbc.update("UPDATE identity_email_deliveries SET encrypted_token = NULL, completed_at = CURRENT_TIMESTAMP WHERE token_id IN (SELECT id FROM identity_email_tokens WHERE account_id = ?) AND completed_at IS NULL", account);
        });
    }
}
