package com.movieplatform.catalog.internal;

import com.movieplatform.TestcontainersConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.ArrayList;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class CatalogPublicCacheTests {
    @Autowired CatalogPublicCache cache;
    @Autowired CatalogStore store;
    @Autowired CatalogListStore lists;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired JsonMapper json;
    @Autowired MockMvc mvc;
    @Autowired PlatformTransactionManager manager;

    @BeforeEach void clean() {
        jdbc.execute("TRUNCATE catalog_tmdb_series_imports, catalog_list_movies, catalog_lists, catalog_movie_genres, catalog_episodes, catalog_seasons, catalog_movies, catalog_genres");
        var keys = redis.keys("movie:catalog:*");
        if (keys != null && !keys.isEmpty()) redis.delete(keys);
    }

    @Test void sharesTypedCacheEntriesAndBoundsPositiveTtl() {
        CatalogMovie value = fixture();
        AtomicInteger reads = new AtomicInteger();
        assertThat(cache.read("detail", CatalogMovie.class, () -> { reads.incrementAndGet(); return value; })).isEqualTo(value);
        assertThat(cache.read("detail", CatalogMovie.class, () -> { throw new AssertionError("cache miss"); })).isEqualTo(value);
        assertThat(reads.get()).isEqualTo(1);
        var secondProcess = new CatalogPublicCache(jdbc, redis, json);
        assertThat(secondProcess.read("detail", CatalogMovie.class, () -> { throw new AssertionError("cross-process miss"); })).isEqualTo(value);
        for (String key : redis.keys("movie:catalog:*")) assertThat(redis.getExpire(key)).isBetween(47L, 72L);
        var type = json.getTypeFactory().constructParametricType(CatalogListPage.class, CatalogListSummary.class);
        CatalogListPage<CatalogListSummary> page = new CatalogListPage<>(List.of(new CatalogListSummary(UUID.randomUUID(), "space", "Space", null)), null);
        cache.read("lists", type, () -> page);
        CatalogListPage<CatalogListSummary> cached = cache.read("lists", type, () -> { throw new AssertionError("generic miss"); });
        assertThat(cached.items().getFirst().slug()).isEqualTo("space");
    }

    @Test void cachesMissingDetailsBrieflyButNeverValidationErrors() {
        AtomicInteger missingReads = new AtomicInteger();
        for (int i = 0; i < 2; i++) assertThatThrownBy(() -> cache.read("missing", CatalogMovie.class, () -> {
            missingReads.incrementAndGet(); throw new CatalogProblem(404);
        })).isInstanceOfSatisfying(CatalogProblem.class, error -> assertThat(error.status()).isEqualTo(404));
        assertThat(missingReads.get()).isEqualTo(1);
        for (String key : redis.keys("movie:catalog:*")) assertThat(redis.getExpire(key)).isBetween(7L, 12L);
        AtomicInteger invalidReads = new AtomicInteger();
        for (int i = 0; i < 2; i++) assertThatThrownBy(() -> cache.read("invalid", CatalogMovie.class, () -> {
            invalidReads.incrementAndGet(); throw new CatalogProblem(400);
        })).isInstanceOf(CatalogProblem.class);
        assertThat(invalidReads.get()).isEqualTo(2);
    }

    @Test void committedWritesInvalidateAndRollbacksKeepTheRevision() {
        var movie = store.createMovie(input("Original", true));
        cache.read("film", CatalogMovie.class, () -> store.movie(movie.id(), true));
        store.replaceMovie(movie.id(), input("Changed", true));
        assertThat(cache.read("film", CatalogMovie.class, () -> store.movie(movie.id(), true)).title()).isEqualTo("Changed");
        long revision = revision();
        new TransactionTemplate(manager).executeWithoutResult(status -> {
            store.replaceMovie(movie.id(), input("Rolled back", true)); status.setRollbackOnly();
        });
        assertThat(revision()).isEqualTo(revision);
        assertThat(cache.read("film", CatalogMovie.class, () -> { throw new AssertionError("rollback invalidated cache"); }).title()).isEqualTo("Changed");
    }

    @Test void cachedPublicViewsAndMissesAreInvalidatedByCatalogChanges() throws Exception {
        var movie = store.createMovie(input("Sintel", true));
        var list = lists.create(new CatalogListInput("sintel", "Sintel films", null, true, List.of(movie.id())));
        mvc.perform(get("/api/v1/movies/" + movie.id())).andExpect(status().isOk());
        mvc.perform(get("/api/v1/lists/sintel")).andExpect(jsonPath("$.movies.length()").value(1));
        mvc.perform(get("/api/v1/search").param("q", "Sintel")).andExpect(jsonPath("$.items.length()").value(1));
        store.replaceMovie(movie.id(), input("Sintel", false));
        mvc.perform(get("/api/v1/movies/" + movie.id())).andExpect(status().isNotFound()).andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(get("/api/v1/lists/sintel")).andExpect(jsonPath("$.movies.length()").value(0));
        mvc.perform(get("/api/v1/search").param("q", "Sintel")).andExpect(jsonPath("$.items.length()").value(0));
        store.replaceMovie(movie.id(), input("Sintel", true));
        mvc.perform(get("/api/v1/movies/" + movie.id())).andExpect(status().isOk());
        lists.replace(list.id(), new CatalogListInput("renamed", "Renamed", null, true, List.of(movie.id())));
        mvc.perform(get("/api/v1/lists/sintel")).andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/lists/renamed")).andExpect(jsonPath("$.name").value("Renamed"));
        assertThat(redis.keys("movie:catalog:*")).isNotEmpty();
    }

    @Test void oldInFlightFillCannotPoisonANewerRevision() throws Exception {
        var original = store.createMovie(input("Old", true));
        CountDownLatch read = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger loads = new AtomicInteger();
        try (var executor = Executors.newSingleThreadExecutor()) {
            var old = executor.submit(() -> cache.read("race", CatalogMovie.class, () -> {
                if (loads.incrementAndGet()>1) return store.movie(original.id(), true);
                read.countDown();
                try { if (!release.await(5, TimeUnit.SECONDS)) throw new AssertionError("timeout"); }
                catch (InterruptedException interrupted) { throw new RuntimeException(interrupted); }
                return original;
            }));
            try {
                assertThat(read.await(5, TimeUnit.SECONDS)).isTrue();
                var changed = store.replaceMovie(original.id(), input("New", true));
                cache.read("race", CatalogMovie.class, () -> changed);
                release.countDown();
                assertThat(old.get(5, TimeUnit.SECONDS).title()).isEqualTo("New");
                assertThat(cache.read("race", CatalogMovie.class, () -> { throw new AssertionError("new cache lost"); }).title()).isEqualTo("New");
            } finally { release.countDown(); }
        }
    }

    @Test void twoInstancesShareOnePositiveAndOneNegativeColdFill() throws Exception {
        CatalogPublicCache other = new CatalogPublicCache(jdbc, redis, json);
        for (boolean missing : List.of(false, true)) {
            AtomicInteger loads = new AtomicInteger();
            var start = new CountDownLatch(1);
            var value = fixture();
            try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
                var results = new ArrayList<Future<Integer>>();
                for (int i=0; i<32; i++) {
                    var instance = i%2==0 ? cache : other;
                    results.add(executor.submit(() -> {
                        start.await();
                        try {
                            instance.read("cold:"+missing, CatalogMovie.class, () -> {
                                loads.incrementAndGet();
                                try { Thread.sleep(150); } catch (InterruptedException e) { throw new RuntimeException(e); }
                                if (missing) throw new CatalogProblem(404);
                                return value;
                            });
                            return 200;
                        } catch (CatalogProblem failure) { return failure.status(); }
                    }));
                }
                start.countDown();
                for (var result: results) assertThat(result.get(10, TimeUnit.SECONDS)).isEqualTo(missing ? 404 : 200);
            }
            assertThat(loads.get()).isEqualTo(1);
        }
    }

    @Test void redisOutageAdmitsAtMostEightConcurrentLoads() throws Exception {
        StringRedisTemplate unavailable=mock(StringRedisTemplate.class);
        when(unavailable.opsForValue()).thenThrow(new DataAccessResourceFailureException("offline"));
        var metrics=new io.micrometer.core.instrument.simple.SimpleMeterRegistry();
        var degraded=new CatalogPublicCache(unavailable,json,new CatalogCacheCoordination(jdbc,manager,metrics));
        var entered=new CountDownLatch(8);
        var release=new CountDownLatch(1);
        try (var executor=Executors.newVirtualThreadPerTaskExecutor()) {
            var running=new ArrayList<Future<CatalogMovie>>();
            for(int i=0;i<8;i++) running.add(executor.submit(() -> degraded.read("outage", CatalogMovie.class, () -> {
                entered.countDown();
                try { release.await(5,TimeUnit.SECONDS); } catch(InterruptedException e) { throw new RuntimeException(e); }
                return fixture();
            })));
            try {
                assertThat(entered.await(5,TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(() -> degraded.read("overflow", CatalogMovie.class, () -> { throw new AssertionError("admission bypassed"); }))
                        .isInstanceOfSatisfying(CatalogProblem.class, e -> assertThat(e.status()).isEqualTo(503));
                assertThat(metrics.find("movie.catalog.cache.failure").tags("stage","payload_admission","cause","capacity").counter()).isNotNull();
                assertThat(metrics.get("movie.catalog.cache.failure").tags("stage","payload_admission","cause","capacity").counter().count()).isEqualTo(1);
            } finally { release.countDown(); }
            for(var result:running) result.get(5,TimeUnit.SECONDS);
        }
    }

    @Test void classifiesRedisFailuresWithoutChangingAuthoritativeFallbackOrLegacyCounts() {
        var metrics=new io.micrometer.core.instrument.simple.SimpleMeterRegistry();
        var coordination=new CatalogCacheCoordination(jdbc,manager,metrics);
        var failures=List.of(
                new org.springframework.data.redis.RedisSystemException("fixture only",new org.springframework.data.redis.RedisConnectionFailureException("wrapper",new io.lettuce.core.RedisCommandTimeoutException("fixture timeout"))),
                new org.springframework.data.redis.RedisConnectionFailureException("fixture connection"),
                new org.springframework.data.redis.RedisSystemException("fixture only",new io.lettuce.core.RedisCommandExecutionException("fixture command")),
                new DataAccessResourceFailureException("private detail must not become a label"));
        var causes=List.of("timeout","connection","command","other");
        var value=fixture();
        for(int i=0;i<failures.size();i++) {
            var unavailable=mock(StringRedisTemplate.class);
            when(unavailable.opsForValue()).thenThrow(failures.get(i));
            assertThat(new CatalogPublicCache(unavailable,json,coordination).read("fixture:"+i,CatalogMovie.class,() -> value)).isEqualTo(value);
            var counter=metrics.find("movie.catalog.cache.failure").tags("stage","redis_read","cause",causes.get(i)).counter();
            assertThat(counter).isNotNull();
            assertThat(counter.count()).isEqualTo(1);
        }
        assertThat(metrics.get("movie.catalog.cache").tag("event","redis_unavailable").counter().count()).isEqualTo(4);
        assertThat(metrics.getMeters()).allSatisfy(meter -> assertThat(meter.getId().getTags().toString()).doesNotContain("private detail","fixture:"));
    }

    @Test void recordsPublishAndReleaseFailuresWhileServingTheAuthoritativeValue() {
        var metrics=new io.micrometer.core.instrument.simple.SimpleMeterRegistry();
        var unavailable=mock(StringRedisTemplate.class);
        when(unavailable.opsForValue()).thenReturn(redis.opsForValue());
        doThrow(new org.springframework.data.redis.RedisConnectionFailureException("fixture only"))
                .when(unavailable).execute(any(org.springframework.data.redis.core.script.RedisScript.class),anyList(),any(Object[].class));
        var value=fixture();
        var instrumented=new CatalogPublicCache(unavailable,json,new CatalogCacheCoordination(jdbc,manager,metrics));
        assertThat(instrumented.read("publish-release",CatalogMovie.class,() -> value)).isEqualTo(value);
        for(String stage:List.of("redis_publish","redis_release")) {
            assertThat(metrics.find("movie.catalog.cache.failure").tags("stage",stage,"cause","connection").counter()).isNotNull();
            assertThat(metrics.get("movie.catalog.cache.failure").tags("stage",stage,"cause","connection").counter().count()).isEqualTo(1);
        }
        assertThat(metrics.get("movie.catalog.cache").tag("event","redis_unavailable").counter().count()).isEqualTo(1);
    }

    @Test void expiredAdmissionSeparatesRevisionAndPayloadAndNeverExecutesTheSupplier() {
        var metrics=new io.micrometer.core.instrument.simple.SimpleMeterRegistry();
        var coordination=new CatalogCacheCoordination(jdbc,manager,metrics);
        long expired=System.nanoTime()-TimeUnit.SECONDS.toNanos(1);
        assertThatThrownBy(() -> coordination.revision(expired)).isInstanceOf(CatalogProblem.class);
        assertThatThrownBy(() -> coordination.load(expired,() -> { throw new AssertionError("expired load admitted"); })).isInstanceOf(CatalogProblem.class);
        for(String stage:List.of("revision_admission","payload_admission")) {
            assertThat(metrics.find("movie.catalog.cache.failure").tags("stage",stage,"cause","deadline").counter()).isNotNull();
            assertThat(metrics.get("movie.catalog.cache.failure").tags("stage",stage,"cause","deadline").counter().count()).isEqualTo(1);
        }
        assertThat(metrics.get("movie.catalog.cache").tag("event","rejected").counter().count()).isEqualTo(2);
    }

    @Test void staleLeaseCannotPublishOrReleaseNewOwner() {
        var leases=new CatalogCacheLease(redis);
        String key="movie:catalog:lease-test";
        String old=leases.acquire(key);
        assertThat(old).isNotNull();
        redis.delete(key+":fill");
        String current=leases.acquire(key);
        assertThat(current).isNotNull();
        assertThat(leases.publish(key,old,"obsolete",60)).isFalse();
        leases.release(key,old);
        assertThat(leases.publish(key,current,"current",60)).isTrue();
        assertThat(redis.opsForValue().get(key)).isEqualTo("current");
        leases.release(key,current);
        assertThat(redis.hasKey(key+":fill")).isFalse();
    }

    @Test void leaseContentionReturnsSafeNoStore503AtTheHttpBoundary() throws Exception {
        UUID id=UUID.randomUUID();
        String request="movie:"+id;
        cache.read(request,CatalogMovie.class,this::fixture);
        String key=redis.keys("movie:catalog:v1:*").iterator().next();
        redis.delete(key);
        var leases=new CatalogCacheLease(redis);
        String owner=leases.acquire(key);
        try {
            mvc.perform(get("/api/v1/movies/"+id)).andExpect(status().isServiceUnavailable())
                    .andExpect(header().string("Cache-Control","no-store"))
                    .andExpect(jsonPath("$.code").value("SERVICE_UNAVAILABLE"));
        } finally { leases.release(key,owner); }
    }

    @Test void slowSupplierSqlTimesOutWithoutPoisoningTheNextRequest() {
        assertThatThrownBy(() -> cache.read("slow",CatalogMovie.class,() -> {
            jdbc.execute("SELECT pg_sleep(2)");
            return fixture();
        })).isInstanceOfSatisfying(CatalogProblem.class,e -> assertThat(e.status()).isEqualTo(503));
        var value=fixture();
        assertThat(cache.read("after-timeout",CatalogMovie.class,() -> value)).isEqualTo(value);
    }

    @Test void supplierTransactionSetupFailureReturns503WithoutLoadingOrRetrying() {
        var unavailable=mock(PlatformTransactionManager.class);
        when(unavailable.getTransaction(any())).thenThrow(new org.springframework.transaction.CannotCreateTransactionException("fixture connection failure"));
        var coordination=new CatalogCacheCoordination(jdbc,unavailable,new io.micrometer.core.instrument.simple.SimpleMeterRegistry());
        var failing=new CatalogPublicCache(redis,json,coordination);
        assertThatThrownBy(() -> failing.read("transaction-failure",CatalogMovie.class,() -> { throw new AssertionError("supplier must not run"); }))
                .isInstanceOfSatisfying(CatalogProblem.class,e -> assertThat(e.status()).isEqualTo(503));
        verify(unavailable,times(1)).getTransaction(any());
    }

    @Test void corruptOrUnavailableRedisFallsBackToTheDatabase() {
        var value = fixture();
        cache.read("corrupt", CatalogMovie.class, () -> value);
        for (String key : redis.keys("movie:catalog:*")) redis.opsForValue().set(key, "{broken-json");
        assertThat(cache.read("corrupt", CatalogMovie.class, () -> value)).isEqualTo(value);
        StringRedisTemplate unavailable = mock(StringRedisTemplate.class);
        when(unavailable.opsForValue()).thenThrow(new DataAccessResourceFailureException("redis offline"));
        var degraded = new CatalogPublicCache(jdbc, unavailable, json);
        assertThat(degraded.read("outage", CatalogMovie.class, () -> value)).isEqualTo(value);
        assertThatThrownBy(() -> degraded.read("missing", CatalogMovie.class, () -> { throw new CatalogProblem(404); }))
                .isInstanceOf(CatalogProblem.class);
    }

    @Test void transactionLocalReadsCannotPoisonAFutureCommittedRevision() {
        var movie = store.createMovie(input("Original", true));
        new TransactionTemplate(manager).executeWithoutResult(status -> {
            store.replaceMovie(movie.id(), input("Rolled back", true));
            assertThat(cache.read("tx", CatalogMovie.class, () -> store.movie(movie.id(), true)).title()).isEqualTo("Rolled back");
            status.setRollbackOnly();
        });
        store.replaceMovie(movie.id(), input("Committed", true));
        assertThat(cache.read("tx", CatalogMovie.class, () -> store.movie(movie.id(), true)).title()).isEqualTo("Committed");
    }

    @Test void missingIdWritesDoNotCommitAnInvalidation() {
        UUID missing = UUID.randomUUID();
        long revision = revision();
        List<Runnable> writes = List.of(() -> store.renameGenre(missing, new GenreInput("Valid")),
                () -> store.deleteGenre(missing), () -> store.deleteMovie(missing), () -> lists.delete(missing));
        for (Runnable write : writes) {
            assertThatThrownBy(write::run).isInstanceOfSatisfying(CatalogProblem.class, error -> assertThat(error.status()).isEqualTo(404));
            assertThat(revision()).isEqualTo(revision);
        }
    }

    @Test void validJsonWithMissingFieldsOrUnpublishedMoviesIsNotTrusted() {
        CatalogMovie movie = fixture();
        MoviePage page = new MoviePage(List.of(movie), null);
        cache.read("shape", MoviePage.class, () -> page);
        String key = redis.keys("movie:catalog:*").iterator().next();
        for (String corrupt : List.of("{\"items\":null,\"nextCursor\":null}",
                json.writeValueAsString(new MoviePage(List.of(new CatalogMovie(movie.id(), "Draft", "", 2010, false, List.of(), movie.createdAt())), null)),
                "{\"items\":[null],\"nextCursor\":null}")) {
            redis.opsForValue().set(key, corrupt);
            assertThat(cache.read("shape", MoviePage.class, () -> page)).isEqualTo(page);
        }
    }

    @Test void concurrentGenreDeleteAndMovieMembershipWriteHaveConsistentLockOrder() throws Exception {
        var genre = store.createGenre(new GenreInput("Concurrent"));
        CountDownLatch ownsRevision = new CountDownLatch(1);
        CountDownLatch replace = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(2)) {
            var writer = executor.submit(() -> new TransactionTemplate(manager).execute(status -> {
                var movie = store.createMovie(input("Concurrent film", true));
                ownsRevision.countDown();
                try { if (!replace.await(10, TimeUnit.SECONDS)) throw new AssertionError("writer timeout"); }
                catch (InterruptedException failure) { throw new RuntimeException(failure); }
                return store.replaceMovie(movie.id(), new MovieInput("Concurrent film", "", 2010, true, List.of(genre.id())));
            }));
            try {
                assertThat(ownsRevision.await(5, TimeUnit.SECONDS)).isTrue();
                var deleter = executor.submit(() -> {
                    try {
                        new TransactionTemplate(manager).executeWithoutResult(status -> {
                            jdbc.execute("SET LOCAL application_name = 'catalog-lock-order-fixture'");
                            store.deleteGenre(genre.id());
                        });
                        return 204;
                    } catch (CatalogProblem failure) { return failure.status(); }
                });
                boolean waiting = false;
                for (int i = 0; i < 100 && !waiting; i++) {
                    waiting = jdbc.queryForObject("SELECT count(*) FROM pg_stat_activity WHERE application_name='catalog-lock-order-fixture' AND wait_event_type='Lock'", Integer.class) > 0;
                    if (!waiting) Thread.sleep(20);
                }
                assertThat(waiting).isTrue();
                replace.countDown();
                assertThat(writer.get(10, TimeUnit.SECONDS).genres()).contains(genre);
                assertThat(deleter.get(10, TimeUnit.SECONDS)).isEqualTo(409);
            } finally { replace.countDown(); }
        }
    }

    private long revision() { return jdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1", Long.class); }
    private MovieInput input(String title, boolean published) { return new MovieInput(title, "", 2010, published, List.of()); }
    private CatalogMovie fixture() { return new CatalogMovie(UUID.randomUUID(), "Fixture", "", 2010, true, List.of(), Instant.parse("2026-01-01T00:00:00Z")); }
}
