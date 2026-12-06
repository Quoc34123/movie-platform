package com.movieplatform.identity.internal;

import com.movieplatform.identity.VerifiedAccounts;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.UUID;

@Service
class VerifiedAccountLookup implements VerifiedAccounts {
    private final JdbcTemplate jdbc;
    VerifiedAccountLookup(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public boolean isVerified(UUID id) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM identity_accounts WHERE id=? AND email_verified)",Boolean.class,id));
    }
}
