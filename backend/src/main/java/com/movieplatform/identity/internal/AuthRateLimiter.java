package com.movieplatform.identity.internal;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;
import org.springframework.dao.DataAccessException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;

@Component
class AuthRateLimiter {
    private static final DefaultRedisScript<Long> COUNTER = new DefaultRedisScript<>("""
            local n = redis.call('INCR', KEYS[1])
            if n == 1 then redis.call('EXPIRE', KEYS[1], 60) end
            return n
            """, Long.class);
    private final StringRedisTemplate redis;
    AuthRateLimiter(StringRedisTemplate redis) { this.redis = redis; }

    void ip(String ip) { attempt("ip", ip == null ? "unknown" : ip, 60); }
    void account(String email) {
        String value = email == null ? "" : email.substring(0, Math.min(email.length(), 300)).strip().toLowerCase(Locale.ROOT);
        attempt("account", value, 5);
    }

    private void attempt(String scope, String value, int limit) {
        try {
            String key = "movie:auth:" + scope + ":" + HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
            Long count = redis.execute(COUNTER, List.of(key));
            if (count == null) throw new AuthFailure(503);
            if (count > limit) throw new AuthFailure(429);
        } catch (DataAccessException failure) { throw new AuthFailure(503); }
        catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException("SHA-256 unavailable"); }
    }
}
