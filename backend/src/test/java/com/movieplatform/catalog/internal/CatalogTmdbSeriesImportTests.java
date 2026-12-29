package com.movieplatform.catalog.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.jobs.JobExecution;
import com.movieplatform.jobs.JobRetry;
import com.sun.net.httpserver.HttpServer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {"spring.data.redis.connect-timeout=5s", "spring.data.redis.timeout=5s"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(CatalogTmdbSeriesImportTests.Services.class)
class CatalogTmdbSeriesImportTests {
    @org.springframework.boot.test.context.TestConfiguration(proxyBeanMethods=false)
    @org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(name="movie.tests.external-services",havingValue="false",matchIfMissing=true)
    @Import(TestcontainersConfiguration.class)
    static class Services { }
    static final String TV = """
        {"id":77,"name":"Fixture series","overview":"First line.\\nSecond line.","first_air_date":"2020-01-02",
        "poster_path":"/series.jpg","genres":[{"id":18,"name":"Drama"}],"number_of_episodes":4,
        "seasons":[{"id":770,"season_number":0,"name":"Specials","episode_count":1},
        {"id":771,"season_number":1,"name":"First season","episode_count":2},
        {"id":772,"season_number":2,"name":"Second season","episode_count":1}]}
        """;
    static final String FIRST = """
        {"id":771,"name":"First season","season_number":1,"episodes":[
        {"id":7711,"episode_number":1,"season_number":1,"show_id":77,"name":"Pilot","overview":"Episode overview.","air_date":"2020-01-02","runtime":24,"still_path":"/pilot.jpg"},
        {"id":7712,"episode_number":2,"season_number":1,"show_id":77,"name":"Next","overview":null,"air_date":null,"runtime":null}]}
        """;
    static final String SECOND = """
        {"id":772,"name":"Second season","season_number":2,"episodes":[
        {"id":7721,"episode_number":1,"season_number":2,"show_id":77,"name":"Return","air_date":"2021-02-03"}]}
        """;
    static volatile String mode = "success";
    static final AtomicInteger calls = new AtomicInteger();
    static final HttpServer upstream;
    static {
        try {
            upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            upstream.createContext("/3/", exchange -> {
                calls.incrementAndGet();
                assertThat(exchange.getRequestHeaders().getFirst("Authorization")).isEqualTo("Bearer fixture-token");
                assertThat(exchange.getRequestURI().getQuery()).contains("language=vi-VN");
                String path = exchange.getRequestURI().getPath();
                int status = 200;
                String body = path.contains("/search/") ? "{\"page\":1,\"total_pages\":1,\"results\":[" + TV + "]}"
                        : path.endsWith("/season/1") ? FIRST : path.endsWith("/season/2") ? SECOND : TV;
                if (mode.equals("rate") || mode.equals("partial-rate") && path.endsWith("/season/2")) status = 429;
                if (mode.equals("wrong-season") && path.endsWith("/season/2")) body = SECOND.replace("\"season_number\":2", "\"season_number\":3");
                if (mode.equals("wrong-id") && path.equals("/3/tv/77")) body = TV.replace("\"id\":77,", "\"id\":78,");
                if (mode.equals("bad-episode") && path.endsWith("/season/1")) body = FIRST.replace("\"episode_number\":2", "\"episode_number\":1000");
                if (mode.equals("missing-episodes") && path.endsWith("/season/2")) body = "{\"id\":772,\"name\":\"Second season\",\"season_number\":2,\"episodes\":[]}";
                if (mode.equals("missing")) status = 404;
                if (mode.equals("invalid-json")) body = "not JSON";
                if (mode.equals("too-many-episodes") && path.equals("/3/tv/77")) body = TV.replace("\"episode_count\":2", "\"episode_count\":1001");
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Retry-After", "3");
                exchange.sendResponseHeaders(status, bytes.length);
                try (var out = exchange.getResponseBody()) { out.write(bytes); }
            });
            upstream.start();
        } catch (Exception failure) { throw new ExceptionInInitializerError(failure); }
    }
    @DynamicPropertySource static void config(DynamicPropertyRegistry registry) {
        registry.add("movie.catalog.tmdb-base-url", () -> "http://127.0.0.1:" + upstream.getAddress().getPort() + "/3");
        registry.add("movie.catalog.tmdb-token", () -> "fixture-token");
    }
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @Autowired CatalogTmdbSeriesImports imports;
    @Autowired CatalogTmdbSeriesClient client;
    @Autowired CatalogTmdbImport movieImports;
    @Autowired CatalogStore catalog;
    @Autowired org.springframework.core.env.Environment environment;

    @BeforeEach void reset() {
        if(environment.getProperty("movie.tests.external-services",Boolean.class,false)) {
            String url=jdbc.execute((org.springframework.jdbc.core.ConnectionCallback<String>) connection->connection.getMetaData().getURL());
            if(url==null || !url.matches("jdbc:postgresql://(?:127\\.0\\.0\\.1|localhost):\\d+/tmdb_series_test_\\d+(?:\\?.*)?"))
                throw new IllegalStateException("External tests require an isolated loopback tmdb_series_test_<number> database");
        }
        jdbc.execute("TRUNCATE catalog_tmdb_series_imports,catalog_list_movies,catalog_lists,catalog_movie_genres,catalog_episodes,catalog_seasons,catalog_movies,catalog_genres,platform_jobs CASCADE");
        mode = "success"; calls.set(0);
    }
    @AfterAll static void stop() { upstream.stop(0); }

    @Test void protectsSearchPreviewEnqueueAndPolling() throws Exception {
        mvc.perform(get("/api/v1/admin/tmdb/series").param("q","Fixture")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/admin/tmdb/series/77").with(user("viewer").roles("VIEWER"))).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/tmdb/series/77/import").with(user("admin").roles("ADMIN"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/admin/tmdb/series/imports/" + UUID.randomUUID()).with(user("admin").roles("ADMIN"))).andExpect(status().isNotFound());
        assertThat(calls.get()).isZero();
    }
    @Test void searchesAndPreviewsRegularSeasonsWithoutWritesOrSecrets() throws Exception {
        mvc.perform(get("/api/v1/admin/tmdb/series").param("q","Fixture").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.items[0].title").value("Fixture series"));
        var response = mvc.perform(get("/api/v1/admin/tmdb/series/77").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.seasons.length()").value(2))
                .andExpect(jsonPath("$.specialsExcluded").value(true)).andExpect(jsonPath("$.importable").value(true))
                .andReturn().getResponse();
        assertThat(response.getContentAsString()).doesNotContain("fixture-token", "Authorization");
        assertThat(count("catalog_movies")).isZero();
    }
    @Test void queuesPromptlyDeduplicatesActiveRequestsAndPollsNoStore() throws Exception {
        JsonNode first = enqueue(); JsonNode again = enqueue();
        assertThat(first.get("jobId").asText()).isEqualTo(again.get("jobId").asText());
        assertThat(calls.get()).isZero();
        assertThat(count("platform_jobs")).isOne();
        mvc.perform(get("/api/v1/admin/tmdb/series/imports/" + first.get("jobId").asText()).with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.status").value("queued"));
    }
    @Test void atomicallyImportsDraftHierarchyAndKeepsMovieSourceNamespaceIndependent() throws Exception {
        var movie = movieImports.create(new TmdbDetails("Independent movie","",2020,77,LocalDate.of(2020,1,1),90,List.of(),null,null,null));
        JsonNode queued = enqueue(); run(queued);
        var state = imports.status(UUID.fromString(queued.get("jobId").asText()));
        assertThat(state.status()).isEqualTo("succeeded");
        assertThat(state.seasonCount()).isEqualTo(2); assertThat(state.episodeCount()).isEqualTo(3);
        assertThat(count("catalog_movies")).isEqualTo(5);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movies WHERE published",Integer.class)).isZero();
        assertThat(movieImports.existing(77)).isEqualTo(movie.id());
        mvc.perform(get("/api/v1/admin/movies/"+state.seriesId()+"/seasons").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.seasons[0].episodes[0].title").value("Pilot"))
                .andExpect(jsonPath("$.seasons[1].episodes[0].seasonNumber").value(2));
        assertThat(jdbc.queryForObject("SELECT runtime_minutes FROM catalog_movies WHERE title='Pilot'",Integer.class)).isEqualTo(24);
        // Verify publication policy against the authoritative store. The unrelated public
        // cache has a hard three-second budget and is covered by its own resilience suite.
        assertThatThrownBy(()->catalog.movie(state.seriesId(),true)).isInstanceOfSatisfying(CatalogProblem.class,
                failure->assertThat(failure.status()).isEqualTo(404));
        int before = calls.get(); run(queued);
        mvc.perform(post("/api/v1/admin/tmdb/series/77/import").with(user("admin").roles("ADMIN")).with(csrf())).andExpect(status().isConflict());
        assertThat(calls.get()).isEqualTo(before);
        mvc.perform(post("/api/v1/admin/movies/"+state.seriesId()+"/tmdb-sync").with(user("admin").roles("ADMIN")).with(csrf())
                .contentType("application/json").content("{\"tmdbId\":77}")).andExpect(status().isBadRequest());
    }
    @Test void midSeasonFailureWritesNoCatalogAndFailedJobsCanBeResubmitted() throws Exception {
        JsonNode queued = enqueue(); mode = "partial-rate";
        assertThatThrownBy(() -> run(queued)).isInstanceOf(JobRetry.class);
        assertThat(count("catalog_movies")).isZero(); assertThat(count("catalog_seasons")).isZero();
        jdbc.update("UPDATE platform_jobs SET status='failed' WHERE id=?",UUID.fromString(queued.get("jobId").asText()));
        assertThat(imports.status(UUID.fromString(queued.get("jobId").asText())).status()).isEqualTo("failed");
        JsonNode retried = enqueue();
        assertThat(retried.get("jobId").asText()).isNotEqualTo(queued.get("jobId").asText());
        mode = "success"; int before = calls.get(); run(queued); assertThat(calls.get()).isEqualTo(before);
        run(retried); assertThat(count("catalog_episodes")).isEqualTo(3);
    }
    @Test void rejectsMismatchedAndUnsupportedHierarchyWithoutPartialWrites() throws Exception {
        for (String invalid : List.of("wrong-id","wrong-season","bad-episode","invalid-json","missing-episodes")) {
            reset(); mode = invalid; JsonNode queued = enqueue();
            assertThatThrownBy(() -> run(queued)).isInstanceOf(Exception.class);
            assertThat(count("catalog_movies")).as(invalid).isZero();
            assertThat(count("catalog_seasons")).isZero();
        }
    }
    @Test void staleFetchedResultCannotCommitOverAResubmittedImport() throws Exception {
        JsonNode old = enqueue(); var bundle = client.load(77);
        UUID oldId = UUID.fromString(old.get("jobId").asText());
        jdbc.update("UPDATE platform_jobs SET status='failed' WHERE id=?",oldId);
        enqueue();
        assertThat(imports.complete(77,oldId,bundle)).isNull();
        assertThat(count("catalog_movies")).isZero();
    }
    @Test void mapsReadFailuresAndRejectsInvalidRequestsWithoutProviderCalls() throws Exception {
        mvc.perform(get("/api/v1/admin/tmdb/series").param("q","x").with(user("admin").roles("ADMIN"))).andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/admin/tmdb/series/0/import").with(user("admin").roles("ADMIN")).with(csrf())).andExpect(status().isBadRequest());
        assertThat(calls.get()).isZero();
        mode = "rate";
        mvc.perform(get("/api/v1/admin/tmdb/series/77").with(user("admin").roles("ADMIN"))).andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After","3"));
        mode = "missing";
        mvc.perform(get("/api/v1/admin/tmdb/series/77").with(user("admin").roles("ADMIN"))).andExpect(status().isNotFound());
    }
    @Test void previewsUnsupportedLimitsButNeverWritesAnOversizedSeries() throws Exception {
        mode="too-many-episodes";
        mvc.perform(get("/api/v1/admin/tmdb/series/77").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.importable").value(false));
        var queued=enqueue();
        assertThatThrownBy(()->run(queued)).isInstanceOf(IllegalArgumentException.class);
        assertThat(count("catalog_movies")).isZero();
    }
    @Test void concurrentRequestsShareOneDurableJob() throws Exception {
        try(var executor=java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var gate=new java.util.concurrent.CountDownLatch(1);
            var a=executor.submit(()->{gate.await();return imports.enqueue(77);});
            var b=executor.submit(()->{gate.await();return imports.enqueue(77);});
            gate.countDown();
            assertThat(a.get().jobId()).isEqualTo(b.get().jobId());
        }
        assertThat(count("platform_jobs")).isOne(); assertThat(calls.get()).isZero();
    }
    @Test void neverReportsSuccessBeforeTheCatalogResultIsVisible() throws Exception {
        var queued=enqueue(); UUID id=UUID.fromString(queued.get("jobId").asText());
        // A poll may read the old catalog row, then observe the newer queue status.
        jdbc.update("UPDATE platform_jobs SET status='succeeded' WHERE id=?",id);
        assertThat(imports.status(id).status()).isEqualTo("processing");
        assertThat(imports.status(id).seriesId()).isNull();
    }
    @Test
    @org.junit.jupiter.api.condition.EnabledIfSystemProperty(named="tmdb.series.simulation-url",matches=".+")
    void importsThroughPostmanSimulationUsingTheRealHttpAdapter() throws Exception {
        var transport=new CatalogTmdbClient(System.getProperty("tmdb.series.simulation-url"),"fixture-token");
        var remote=new CatalogTmdbSeriesClient(transport);
        assertThat(remote.search("Fixture",1).items()).hasSize(1);
        var queued=enqueue();
        var metrics=new SimpleMeterRegistry();
        new CatalogTmdbSeriesJobHandler(imports,remote,new CatalogTmdbBreaker(metrics),metrics)
                .handle(new JobExecution(UUID.fromString(queued.get("jobId").asText()),"catalog.tmdb-series-import","{\"tmdbId\":77}",1));
        var state=imports.status(UUID.fromString(queued.get("jobId").asText()));
        assertThat(state.status()).isEqualTo("succeeded");
        assertThat(state.seasonCount()).isEqualTo(2); assertThat(state.episodeCount()).isEqualTo(3);
        assertThat(count("catalog_movies")).isEqualTo(4);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movies WHERE published",Integer.class)).isZero();
        assertThat(calls.get()).isZero();
    }
    private int count(String table) { return jdbc.queryForObject("SELECT count(*) FROM " + table,Integer.class); }
    private JsonNode enqueue() throws Exception {
        return json.readTree(mvc.perform(post("/api/v1/admin/tmdb/series/77/import").with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isAccepted()).andExpect(header().string("Cache-Control","no-store")).andReturn().getResponse().getContentAsString());
    }
    private void run(JsonNode queued) throws Exception {
        var metrics = new SimpleMeterRegistry();
        new CatalogTmdbSeriesJobHandler(imports,client,new CatalogTmdbBreaker(metrics),metrics)
                .handle(new JobExecution(UUID.fromString(queued.get("jobId").asText()),"catalog.tmdb-series-import","{\"tmdbId\":77}",1));
    }
}
