package com.movieplatform.identity.internal;

import com.movieplatform.identity.IdentityRuleViolation;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.context.annotation.Lazy;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.UUID;

import static com.movieplatform.identity.IdentityRuleViolation.Reason.DUPLICATE_EMAIL;

@Service
class IdentityAccounts {
    private final JdbcTemplate jdbc;
    private final IdentityPasswords passwords;
    private final IdentityInput input;
    private final TransactionTemplate transactions;
    private final IdentityEmails emails;

    IdentityAccounts(JdbcTemplate jdbc, IdentityPasswords passwords, IdentityInput input,
                     PlatformTransactionManager manager, @Lazy IdentityEmails emails) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.input = input;
        this.transactions = new TransactionTemplate(manager);
        this.emails = emails;
    }

    UUID createViewer(String email, String password, String name) {
        return create(email, password, name, "VIEWER");
    }

    UUID createAdmin(String email, String password) {
        return create(email, password, "Admin", "ADMIN");
    }

    private UUID create(String rawEmail, String password, String rawName, String role) {
        String email = input.email(rawEmail);
        String name = IdentityInput.name(rawName);
        String hash = passwords.encode(password);
        return transactions.execute(status -> {
            UUID id = UUID.randomUUID();
            var inserted = jdbc.query("""
                    INSERT INTO identity_accounts (id, email, password_hash, role)
                    VALUES (?, ?, ?, ?) ON CONFLICT (email) DO NOTHING RETURNING id
                    """, (rs, row) -> rs.getObject("id", UUID.class), id, email, hash, role);
            if (inserted.isEmpty()) throw new IdentityRuleViolation(DUPLICATE_EMAIL);
            UUID profileId = UUID.randomUUID();
            jdbc.update("INSERT INTO identity_profiles (id, account_id, slot, name) VALUES (?, ?, 1, ?)",
                    profileId, id, name);
            jdbc.update("INSERT INTO identity_audit_log (id, account_id, profile_id, event) VALUES (?, ?, ?, ?)",
                    UUID.randomUUID(), id, profileId, role.equals("ADMIN") ? "ADMIN_CREATED" : "ACCOUNT_CREATED");
            if (role.equals("VIEWER")) emails.issue(id, "VERIFY");
            return id;
        });
    }
}
