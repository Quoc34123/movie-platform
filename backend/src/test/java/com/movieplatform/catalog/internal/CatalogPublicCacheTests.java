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
        jdbc.execute("TRUNCATE catalog_list_movies, catalog_lists, catalog_movie_genres, catalog_movies, catalog_genres");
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
        try (var executor = Executors.newSingleThreadExecutor()) {
            var old = executor.submit(() -> cache.read("race", CatalogMovie.class, () -> {
                read.countDown();
                try { if (!release.await(5, TimeUnit.SECONDS)) throw new AssertionError("timeout"); }
                catch (InterruptedException interrupted) { throw new RuntimeException(interrupted); }
                return original;
            }));
            try {
                assertThat(read.await(5, TimeUnit.SECONDS)).isTrue();
                var changed = store.replaceMovie(original.id(), input("New", true));
                cache.read("race", CatalogMovie.class, () -> changed);
                release.countDown(); old.get(5, TimeUnit.SECONDS);
                assertThat(cache.read("race", CatalogMovie.class, () -> { throw new AssertionError("new cache lost"); }).title()).isEqualTo("New");
            } finally { release.countDown(); }
        }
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
