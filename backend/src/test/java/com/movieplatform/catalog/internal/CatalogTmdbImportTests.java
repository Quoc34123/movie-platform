package com.movieplatform.catalog.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.sun.net.httpserver.HttpServer;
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
import tools.jackson.databind.json.JsonMapper;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production")
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class CatalogTmdbImportTests {
    static final String DETAIL = """
        {"id":45745,"title":"Sintel","overview":"A young woman searches for a dragon.","release_date":"2010-09-30",
        "runtime":14,"genres":[{"id":16,"name":"Animation"},{"id":14,"name":"Fantasy"}],
        "poster_path":"/sintel.jpg","backdrop_path":"/sintel-bg.jpg","vote_average":7.4}
        """;
    static final AtomicInteger upstreamStatus = new AtomicInteger(200), calls = new AtomicInteger();
    static volatile String details = DETAIL;
    static final HttpServer upstream;
    static {
        try {
            upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            upstream.createContext("/3/", exchange -> {
                calls.incrementAndGet();
                assertThat(exchange.getRequestHeaders().getFirst("Authorization")).isEqualTo("Bearer fixture-token");
                assertThat(exchange.getRequestURI().getQuery()).contains("language=en-US");
                String body = exchange.getRequestURI().getPath().contains("/search/")
                        ? "{\"page\":1,\"total_pages\":1,\"results\":[" + details + "]}" : details;
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Retry-After", "3");
                exchange.sendResponseHeaders(upstreamStatus.get(), bytes.length);
                try (var out = exchange.getResponseBody()) { out.write(bytes); }
            });
            upstream.start();
        } catch (Exception e) { throw new ExceptionInInitializerError(e); }
    }
    @DynamicPropertySource static void properties(DynamicPropertyRegistry registry) {
        registry.add("movie.catalog.tmdb-base-url", () -> "http://127.0.0.1:" + upstream.getAddress().getPort() + "/3");
        registry.add("movie.catalog.tmdb-token", () -> "fixture-token");
    }
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @Autowired CatalogTmdbImport imports;
    @Autowired CatalogTmdbClient client;
    @BeforeEach void reset() {
        jdbc.execute("TRUNCATE catalog_list_movies,catalog_lists,catalog_movie_genres,catalog_episodes, catalog_seasons, catalog_movies,catalog_genres CASCADE");
        upstreamStatus.set(200); calls.set(0); details = DETAIL;
    }
    @AfterAll static void stop() { upstream.stop(0); }

    @Test void protectsAdminReadAndImportWithExistingRoleAndCsrfRules() throws Exception {
        mvc.perform(get("/api/v1/admin/tmdb/movies").param("q", "Sintel")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/admin/tmdb/movies").param("q", "Sintel").with(user("viewer").roles("VIEWER")))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/tmdb/movies/45745/import").with(user("admin").roles("ADMIN")))
                .andExpect(status().isForbidden());
        assertThat(calls.get()).isZero();
    }

    @Test void searchesAndPreviewsAuthoritativeMetadataWithoutLeakingCredentials() throws Exception {
        mvc.perform(get("/api/v1/admin/tmdb/movies").param("q", "Sintel").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.items[0].tmdbId").value(45745));
        var response = mvc.perform(get("/api/v1/admin/tmdb/movies/45745").with(user("admin").roles("ADMIN")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.movie.runtimeMinutes").value(14))
                .andExpect(jsonPath("$.movie.releaseDate").value("2010-09-30"))
                .andExpect(jsonPath("$.movie.voteAverage").value(7.4))
                .andExpect(jsonPath("$.importedMovieId").isEmpty()).andReturn().getResponse();
        assertThat(response.getContentAsString()).doesNotContain("fixture-token", "Authorization");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movies", Integer.class)).isZero();
    }

    @Test void importsAllMetadataAsDraftReusesGenresAndRetainsEditorialMetadataOnEdit() throws Exception {
        UUID animation = UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_genres(id,name) VALUES (?,?)", animation, "Animation");
        String body = importSintel();
        String id = json.readTree(body).get("id").asText();
        var movie = json.readTree(body);
        assertThat(movie.get("published").asBoolean()).isFalse();
        assertThat(movie.get("tmdbId").asInt()).isEqualTo(45745);
        assertThat(movie.get("rating").get("source").asText()).isEqualTo("TMDB");
        assertThat(movie.get("poster").asText()).isEqualTo("https://image.tmdb.org/t/p/w500/sintel.jpg");
        assertThat(jdbc.queryForObject("SELECT runtime_minutes FROM catalog_movies WHERE id=?", Integer.class, UUID.fromString(id))).isEqualTo(14);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_genres WHERE lower(name)='animation'", Integer.class)).isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movie_genres WHERE movie_id=?", Integer.class, UUID.fromString(id))).isEqualTo(2);
        mvc.perform(get("/api/v1/movies/" + id)).andExpect(status().isNotFound());
        mvc.perform(put("/api/v1/admin/movies/" + id).with(user("admin").roles("ADMIN")).with(csrf())
                .contentType("application/json").content("{\"title\":\"Sintel edited\",\"synopsis\":\"Editorial text\",\"releaseYear\":2010,\"published\":false,\"genreIds\":[]}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.runtimeMinutes").value(14))
                .andExpect(jsonPath("$.tmdbId").value(45745));
    }

    @Test void duplicateImportDoesNotFetchAgainOrOverwriteAnExistingDraft() throws Exception {
        String id = json.readTree(importSintel()).get("id").asText();
        int before = calls.get();
        mvc.perform(post("/api/v1/admin/tmdb/movies/45745/import").with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isConflict());
        assertThat(calls.get()).isEqualTo(before);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movies WHERE tmdb_id=45745", Integer.class)).isOne();
        mvc.perform(get("/api/v1/admin/tmdb/movies/45745").with(user("admin").roles("ADMIN")))
                .andExpect(jsonPath("$.importedMovieId").value(id));
    }

    @Test void concurrentImportsCommitExactlyOneMovieAndNoPartialGenreAssociations() throws Exception {
        TmdbDetails metadata = client.fetch(45745);
        var start = new java.util.concurrent.CountDownLatch(1);
        try (var pool = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            java.util.concurrent.Callable<Integer> work = () -> {
                start.await();
                try { imports.create(metadata); return 201; }
                catch (CatalogProblem problem) { return problem.status(); }
            };
            var first = pool.submit(work); var second = pool.submit(work); start.countDown();
            assertThat(java.util.List.of(first.get(30,java.util.concurrent.TimeUnit.SECONDS),second.get(30,java.util.concurrent.TimeUnit.SECONDS)))
                    .containsExactlyInAnyOrder(201,409);
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movies WHERE tmdb_id=45745",Integer.class)).isOne();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movie_genres",Integer.class)).isEqualTo(2);
    }

    @Test void handlesNullableMetadataWithoutInventingValues() throws Exception {
        details = "{\"id\":45745,\"title\":\"Sintel\",\"overview\":null,\"release_date\":null,\"runtime\":null,\"genres\":[],\"poster_path\":null,\"backdrop_path\":null,\"vote_average\":null}";
        var body = json.readTree(importSintel());
        assertThat(body.get("synopsis").asText()).isEmpty();
        assertThat(body.get("releaseYear").isNull()).isTrue();
        assertThat(body.get("runtimeMinutes").isNull()).isTrue();
        assertThat(body.get("poster").isNull()).isTrue();
    }

    @Test void mapsUpstreamFailuresSafelyAndDoesNotWritePartialImports() throws Exception {
        upstreamStatus.set(429);
        mvc.perform(post("/api/v1/admin/tmdb/movies/45745/import").with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isTooManyRequests()).andExpect(header().string("Retry-After", "3"));
        upstreamStatus.set(401);
        mvc.perform(get("/api/v1/admin/tmdb/movies/45745").with(user("admin").roles("ADMIN")))
                .andExpect(status().isBadGateway());
        upstreamStatus.set(404);
        mvc.perform(get("/api/v1/admin/tmdb/movies/45745").with(user("admin").roles("ADMIN")))
                .andExpect(status().isNotFound());
        upstreamStatus.set(200); details = "not-json";
        mvc.perform(post("/api/v1/admin/tmdb/movies/45745/import").with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isBadGateway());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movies", Integer.class)).isZero();
    }

    @Test void rejectsInvalidInputWithoutCallingProvider() throws Exception {
        mvc.perform(get("/api/v1/admin/tmdb/movies").param("q", "x").with(user("admin").roles("ADMIN")))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/admin/tmdb/movies").param("q", "Sintel").param("page", "501").with(user("admin").roles("ADMIN")))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/admin/tmdb/movies/0/import").with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isBadRequest());
        assertThat(calls.get()).isZero();
    }

    private String importSintel() throws Exception {
        return mvc.perform(post("/api/v1/admin/tmdb/movies/45745/import").with(user("admin").roles("ADMIN")).with(csrf()))
                .andExpect(status().isCreated()).andExpect(header().string("Cache-Control", "no-store"))
                .andReturn().getResponse().getContentAsString();
    }
}
