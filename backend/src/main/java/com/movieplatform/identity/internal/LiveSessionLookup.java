package com.movieplatform.identity.internal;
import com.movieplatform.identity.LiveSessions;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.UUID;
@Service
class LiveSessionLookup implements LiveSessions {
    private final JdbcTemplate jdbc;
    LiveSessionLookup(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    public boolean isActive(UUID account,UUID session) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM identity_sessions s JOIN identity_accounts a ON a.id=s.account_id WHERE s.id=? AND s.account_id=? AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp())",Boolean.class,session,account));
    }
}
