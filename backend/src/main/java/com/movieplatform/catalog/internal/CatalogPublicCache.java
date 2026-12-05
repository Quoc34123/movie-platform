package com.movieplatform.catalog.internal;

import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JavaType;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Supplier;

/** Cache only public DTOs. PostgreSQL revisions fence fills across processes and Redis outages. */
@Component
class CatalogPublicCache {
    private final JdbcTemplate jdbc;
    private final StringRedisTemplate redis;
    private final JsonMapper json;

    CatalogPublicCache(JdbcTemplate jdbc, StringRedisTemplate redis, JsonMapper json) {
        this.jdbc = jdbc; this.redis = redis; this.json = json;
    }

    <T> T read(String request, Class<T> type, Supplier<T> load) {
        return read(request, json.constructType(type), load);
    }

    <T> T read(String request, JavaType type, Supplier<T> load) {
        // A rolled-back revision could later be reused by a different committed transaction.
        if (TransactionSynchronizationManager.isActualTransactionActive()) return load.get();
        long revision = revision();
        String key = "movie:catalog:v1:" + revision + ":" + digest(type.toCanonical() + ":" + request);
        String stored = null;
        try { stored = redis.opsForValue().get(key); }
        catch (DataAccessException unavailable) { /* Redis is auxiliary. */ }
        if (stored != null && revision == revision()) {
            if (stored.equals("404")) throw new CatalogProblem(404);
            try {
                T cached = json.readValue(stored, type);
                if (validPublicValue(cached)) return cached;
            } catch (JacksonException malformed) { /* Replace a corrupt entry using authoritative data. */ }
        }
        T value;
        try { value = load.get(); }
        catch (CatalogProblem failure) {
            if (failure.status() == 404) save(key, "404", 8, 12);
            throw failure;
        }
        try { save(key, json.writeValueAsString(value), 48, 72); }
        catch (JacksonException cannotSerialize) { /* Serving data must not depend on caching. */ }
        return value;
    }

    private long revision() {
        return jdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1", Long.class);
    }

    private static boolean validPublicValue(Object value) {
        return switch (value) {
            case CatalogMovie movie -> movie.id() != null && movie.title() != null && !movie.title().isBlank()
                    && movie.synopsis() != null && movie.createdAt() != null && movie.published()
                    && validItems(movie.genres());
            case MoviePage page -> validItems(page.items());
            case GenrePage page -> validItems(page.items());
            case CatalogGenre genre -> genre.id() != null && genre.name() != null && !genre.name().isBlank();
            case CatalogListPage<?> page -> validItems(page.items());
            case CatalogListSummary list -> list.id() != null && list.slug() != null && list.name() != null;
            case CatalogListPublic list -> list.id() != null && list.slug() != null && list.name() != null && validItems(list.movies());
            case null, default -> false;
        };
    }

    private static boolean validItems(java.util.List<?> items) {
        return items != null && items.stream().allMatch(CatalogPublicCache::validPublicValue);
    }

    private void save(String key, String value, int minimum, int maximum) {
        try { redis.opsForValue().set(key, value, Duration.ofSeconds(ThreadLocalRandom.current().nextInt(minimum, maximum + 1))); }
        catch (DataAccessException unavailable) { /* Old namespaces remain fenced when Redis recovers. */ }
    }

    private static String digest(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
}
