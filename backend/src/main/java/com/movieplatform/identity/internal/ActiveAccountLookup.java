package com.movieplatform.identity.internal;

import com.movieplatform.identity.ActiveAccounts;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import java.util.UUID;

@Service
class ActiveAccountLookup implements ActiveAccounts {
    private final JdbcTemplate jdbc;
    ActiveAccountLookup(JdbcTemplate jdbc) { this.jdbc=jdbc; }

    @Override
    @Transactional(propagation=Propagation.MANDATORY)
    public boolean lockVerified(UUID account) {
        var rows=jdbc.queryForList("SELECT email_verified FROM identity_accounts WHERE id=? FOR UPDATE",Boolean.class,account);
        return !rows.isEmpty() && rows.getFirst();
    }
}
