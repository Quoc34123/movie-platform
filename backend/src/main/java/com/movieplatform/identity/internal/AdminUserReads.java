package com.movieplatform.identity.internal;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

@Service
class AdminUserReads {
    private final JdbcTemplate jdbc;
    // Select only public directory fields; never materialize password/session data.
    private static final String SUMMARY = """
            SELECT a.id, a.email, a.role, a.email_verified, a.created_at,
                (SELECT p.name FROM identity_profiles p WHERE p.account_id=a.id ORDER BY p.slot LIMIT 1) AS name
            FROM identity_accounts a
            """;

    AdminUserReads(JdbcTemplate jdbc) { this.jdbc = jdbc; }

    AdminUserPage list(int limit, UUID before, String rawQuery, String role, String verified) {
        String query = rawQuery == null ? "" : rawQuery.strip();
        if (limit < 1 || limit > 50 || query.codePointCount(0, query.length()) > 100
                || (role != null && !role.equals("ADMIN") && !role.equals("VIEWER"))
                || (verified != null && !verified.equals("true") && !verified.equals("false"))) throw new AuthFailure(400);
        var args = new ArrayList<Object>();
        var sql = new StringBuilder("SELECT * FROM (" + SUMMARY + ") u WHERE true");
        if (before != null) {
            var anchors = jdbc.query("SELECT created_at FROM identity_accounts WHERE id=?", (rs,n) -> rs.getTimestamp(1), before);
            if (anchors.isEmpty()) throw new AuthFailure(400);
            sql.append(" AND (created_at,id) < (?,?)"); args.add(anchors.getFirst()); args.add(before);
        }
        if (!query.isEmpty()) {
            // POSITION treats %, _ and backslashes literally rather than as LIKE patterns.
            sql.append(" AND (position(lower(?) in lower(email)) > 0 OR position(lower(?) in lower(name)) > 0)");
            args.add(query); args.add(query);
        }
        if (role != null) { sql.append(" AND role=?"); args.add(role); }
        if (verified != null) { sql.append(" AND email_verified=?"); args.add(Boolean.valueOf(verified)); }
        sql.append(" ORDER BY created_at DESC,id DESC LIMIT ?"); args.add(limit+1);
        var rows = jdbc.query(sql.toString(), AdminUserReads::summary, args.toArray());
        boolean more = rows.size() > limit;
        if (more) rows = rows.subList(0,limit);
        return new AdminUserPage(rows, more ? rows.getLast().id() : null);
    }

    AdminUserDetail detail(UUID id) {
        var rows = jdbc.query(SUMMARY + " WHERE a.id=?", AdminUserReads::summary, id);
        if (rows.isEmpty()) throw new AuthFailure(404);
        var user = rows.getFirst();
        var profiles = jdbc.query("SELECT id,name FROM identity_profiles WHERE account_id=? ORDER BY slot",
                (rs,n) -> new AdminUserProfile(rs.getObject("id",UUID.class), rs.getString("name")), id);
        var activity = jdbc.query("SELECT event,created_at FROM identity_audit_log WHERE account_id=? ORDER BY created_at DESC,id DESC LIMIT 10",
                (rs,n) -> new AdminUserActivity(rs.getString("event"),rs.getTimestamp("created_at").toInstant()), id);
        return new AdminUserDetail(user.id(),user.email(),user.role(),user.emailVerified(),user.createdAt(),user.name(),profiles,activity);
    }

    private static AdminUserSummary summary(ResultSet rs, int row) throws SQLException {
        return new AdminUserSummary(rs.getObject("id",UUID.class),rs.getString("email"),rs.getString("role"),
                rs.getBoolean("email_verified"),rs.getTimestamp("created_at").toInstant(),rs.getString("name"));
    }
}

record AdminUserSummary(UUID id, String email, String role, boolean emailVerified, Instant createdAt, String name) { }
record AdminUserPage(List<AdminUserSummary> items, UUID nextCursor) { }
record AdminUserProfile(UUID id, String name) { }
record AdminUserActivity(String event, Instant createdAt) { }
record AdminUserDetail(UUID id, String email, String role, boolean emailVerified, Instant createdAt, String name,
                       List<AdminUserProfile> profiles, List<AdminUserActivity> recentActivity) { }
