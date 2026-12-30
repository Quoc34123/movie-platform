package com.movieplatform.catalog.internal;

import org.springframework.dao.DataAccessException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JavaType;
import tools.jackson.databind.json.JsonMapper;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.concurrent.ThreadLocalRandom;
import java.util.function.Supplier;
import java.util.concurrent.TimeUnit;
import static com.movieplatform.catalog.internal.CatalogCacheCoordination.Stage.*;
import static com.movieplatform.catalog.internal.CatalogCacheCoordination.Cause.*;

/** Cache only public DTOs. PostgreSQL revisions fence fills across processes and Redis outages. */
@Component
class CatalogPublicCache {
    private final StringRedisTemplate redis;
    private final JsonMapper json;
    private final CatalogCacheCoordination coordination;
    private final CatalogCacheLease leases;

    CatalogPublicCache(JdbcTemplate jdbc, StringRedisTemplate redis, JsonMapper json) {
        this(redis,json,new CatalogCacheCoordination(jdbc));
    }

    @Autowired CatalogPublicCache(StringRedisTemplate redis, JsonMapper json, CatalogCacheCoordination coordination) {
        this.redis=redis; this.json=json; this.coordination=coordination;
        this.leases=new CatalogCacheLease(redis);
    }

    <T> T read(String request, Class<T> type, Supplier<T> load) {
        return read(request, json.constructType(type), load);
    }

    <T> T read(String request, JavaType type, Supplier<T> load) {
        // A rolled-back revision could later be reused by a different committed transaction.
        if (TransactionSynchronizationManager.isActualTransactionActive()) return load.get();
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(3);
        long waitUntil=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
        String suffix=digest(type.toCanonical()+":"+request);
        while(System.nanoTime()<deadline) {
            long revision=revision(deadline);
            String key="movie:catalog:v1:"+revision+":"+suffix;
            String owner=null;
            CatalogCacheCoordination.Stage redisStage=REDIS_READ;
            try {
                T cached=cached(key,type,revision,deadline);
                if(cached!=null) return cached;
                redisStage=REDIS_ACQUIRE;
                owner=leases.acquire(key);
                if(owner!=null) {
                    // Another owner may have published just before releasing its lease.
                    redisStage=REDIS_READ;
                    cached=cached(key,type,revision,deadline);
                    if(cached!=null) return cached;
                    if(revision!=revision(deadline)) continue;
                    return fill(key,owner,revision,deadline,load);
                }
            } catch(RevisionChanged changed) { continue;
            } catch(DataAccessException unavailable) {
                coordination.redisFailure(redisStage,unavailable);
                return fallback(deadline,load);
            } finally {
                if(owner!=null) {
                    try { leases.release(key,owner); }
                    catch(DataAccessException unavailable) { coordination.redisFailure(REDIS_RELEASE,unavailable); }
                }
            }
            if(System.nanoTime()>=waitUntil) break;
            coordination.event("wait");
            try { Thread.sleep(ThreadLocalRandom.current().nextLong(25,76)); }
            catch(InterruptedException interrupted) {
                coordination.failure(COORDINATION_WAIT,INTERRUPTED);
                Thread.currentThread().interrupt(); throw new CatalogProblem(503);
            }
        }
        coordination.event("wait_timeout");
        coordination.failure(COORDINATION_WAIT,System.nanoTime()>=deadline ? DEADLINE : TIMEOUT);
        throw new CatalogProblem(503);
    }

    private long revision(long deadline) {
        try { return coordination.revision(deadline); }
        catch(DataAccessException unavailable) { throw new CatalogProblem(503); }
    }

    private <T> T cached(String key,JavaType type,long revision,long deadline) {
        String stored=redis.opsForValue().get(key);
        if(stored==null) return null;
        if(revision!=revision(deadline)) throw new RevisionChanged();
        if(stored.equals("404")) throw new CatalogProblem(404);
        try {
            T cached=json.readValue(stored,type);
            if(validPublicValue(cached)) { coordination.event("hit"); return cached; }
        } catch(JacksonException malformed) { /* The current owner replaces corrupt public entries. */ }
        return null;
    }

    private <T> T fill(String key,String owner,long revision,long deadline,Supplier<T> load) {
        T value=null;
        CatalogProblem missing=null;
        try { value=load(deadline,load); }
        catch(CatalogProblem failure) { if(failure.status()!=404) throw failure; missing=failure; }
        if(revision!=revision(deadline)) throw new RevisionChanged();
        try {
            String payload=missing==null ? json.writeValueAsString(value) : "404";
            int ttl=missing==null ? ThreadLocalRandom.current().nextInt(48,73) : ThreadLocalRandom.current().nextInt(8,13);
            if(!leases.publish(key,owner,payload,ttl)) throw new RevisionChanged();
        } catch(JacksonException serialization) { /* The owner may serve its authoritative result. */
        } catch(DataAccessException unavailable) { coordination.redisFailure(REDIS_PUBLISH,unavailable); }
        if(missing!=null) throw missing;
        return value;
    }

    private <T> T fallback(long deadline,Supplier<T> supplier) {
        while(System.nanoTime()<deadline) {
            long revision=revision(deadline);
            T value=null;
            CatalogProblem missing=null;
            try { value=load(deadline,supplier); }
            catch(CatalogProblem failure) { if(failure.status()!=404) throw failure; missing=failure; }
            if(revision!=revision(deadline)) continue;
            if(missing!=null) throw missing;
            return value;
        }
        coordination.failure(FALLBACK,DEADLINE);
        throw new CatalogProblem(503);
    }

    private <T> T load(long deadline,Supplier<T> supplier) {
        try { return coordination.load(deadline,supplier); }
        catch(DataAccessException | org.springframework.transaction.TransactionException unavailable) { throw new CatalogProblem(503); }
    }

    private static final class RevisionChanged extends RuntimeException {}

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
            case CatalogEpisode episode -> episode.id() != null && episode.seriesId() != null && episode.seasonId() != null
                    && episode.published() && episode.title() != null && !episode.title().isBlank() && episode.synopsis() != null
                    && episode.number() >= 1 && episode.number() <= 999 && episode.seasonNumber() >= 1 && episode.seasonNumber() <= 999;
            case CatalogSeason season -> season.id() != null && season.seriesId() != null && season.title() != null
                    && !season.title().isBlank() && season.number() >= 1 && season.number() <= 999
                    && validItems(season.episodes()) && season.episodes().size() <= 1000
                    && season.episodes().stream().allMatch(episode -> episode.seriesId().equals(season.seriesId())
                        && episode.seasonId().equals(season.id()) && episode.seasonNumber() == season.number());
            case SeriesHierarchy hierarchy -> hierarchy.seriesId() != null && validItems(hierarchy.seasons())
                    && hierarchy.seasons().size() <= 50
                    && hierarchy.seasons().stream().allMatch(season -> season.seriesId().equals(hierarchy.seriesId()));
            case EpisodeContext context -> context.series() != null && context.series().id() != null
                    && context.series().title() != null && !context.series().title().isBlank()
                    && validContextEpisode(context.episode(), context.series().id())
                    && (context.previous() == null || validContextEpisode(context.previous(), context.series().id()))
                    && (context.next() == null || validContextEpisode(context.next(), context.series().id()));
            case null, default -> false;
        };
    }

    private static boolean validContextEpisode(CatalogEpisode episode, java.util.UUID seriesId) {
        return validPublicValue(episode) && episode.seriesId().equals(seriesId);
    }

    private static boolean validItems(java.util.List<?> items) {
        return items != null && items.stream().allMatch(CatalogPublicCache::validPublicValue);
    }

    private static String digest(String value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8))); }
        catch (NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }
}
