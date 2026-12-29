package com.movieplatform.catalog.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.jobs.JobExecution;
import com.sun.net.httpserver.HttpServer;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.json.JsonMapper;

import java.util.UUID;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class CatalogTmdbSyncTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @Autowired CatalogTmdbSync sync;
    private String admin;
    private String viewer;

    private CatalogTmdbJobHandler handler(CatalogTmdbClient client) {
        return new CatalogTmdbJobHandler(sync, client, new CatalogTmdbBreaker(System::nanoTime),
                new io.micrometer.core.instrument.simple.SimpleMeterRegistry());
    }

    @BeforeEach void clean() throws Exception {
        jdbc.execute("TRUNCATE catalog_tmdb_series_imports, catalog_list_movies, catalog_lists, catalog_movie_genres, catalog_episodes, catalog_seasons, catalog_movies, catalog_genres, identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts, platform_jobs");
        admin = account("sync-admin@example.com", "ADMIN");
        viewer = account("sync-viewer@example.com", "VIEWER");
    }

    @Test void adminRequestQueuesReferenceOnlyJobAndNewerRequestSupersedesOlder() throws Exception {
        UUID movieId = UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,synopsis,published) VALUES (?,?,?,true)", movieId, "Existing", "Good data");
        String path = "/api/v1/admin/movies/" + movieId + "/tmdb-sync";
        mvc.perform(post(path).with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"tmdbId\":11}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post(path).with(csrf()).header("Authorization", "Bearer " + viewer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"tmdbId\":11}"))
                .andExpect(status().isForbidden());
        mvc.perform(post(path).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"tmdbId\":11}"))
                .andExpect(status().isForbidden());
        String first = mvc.perform(post(path).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"tmdbId\":11}"))
                .andExpect(status().isAccepted()).andExpect(header().string("Cache-Control", "no-store"))
                .andReturn().getResponse().getContentAsString();
        String second = mvc.perform(post(path).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"tmdbId\":11}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(first).get("jobId").asText()).isNotEqualTo(json.readTree(second).get("jobId").asText());
        assertThat(jdbc.queryForObject("SELECT sync_generation FROM catalog_movies WHERE id = ?", Long.class, movieId)).isEqualTo(2L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs WHERE type = 'catalog.tmdb-sync'", Integer.class)).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT min(max_attempts) FROM platform_jobs WHERE type = 'catalog.tmdb-sync'", Integer.class)).isEqualTo(3);
        assertThat(jdbc.queryForObject("SELECT payload::text FROM platform_jobs WHERE id = ?", String.class,
                UUID.fromString(json.readTree(first).get("jobId").asText()))).doesNotContain("token");
        assertThat(jdbc.queryForObject("SELECT title FROM catalog_movies WHERE id = ?", String.class, movieId)).isEqualTo("Existing");
    }

    @Test void invalidTmdbIdAndMissingMovieNeverQueueAJob() throws Exception {
        UUID movieId = UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,synopsis,published) VALUES (?,?,?,false)", movieId, "Original", "Good data");
        String path = "/api/v1/admin/movies/" + movieId + "/tmdb-sync";
        mvc.perform(post(path).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"tmdbId\":0}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/admin/movies/" + UUID.randomUUID() + "/tmdb-sync").with(csrf())
                .header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"tmdbId\":11}"))
                .andExpect(status().isNotFound());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM platform_jobs WHERE type = 'catalog.tmdb-sync'", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT sync_generation FROM catalog_movies WHERE id = ?", Long.class, movieId)).isZero();
    }

    @Test void workerAppliesOnlyCurrentGenerationAndPreservesEditorialFields() throws Exception {
        UUID movieId = UUID.randomUUID();
        UUID genreId = UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_genres(id,name) VALUES (?,?)", genreId, "Drama");
        jdbc.update("INSERT INTO catalog_movies(id,title,synopsis,published) VALUES (?,?,?,true)", movieId, "Original", "Good data");
        jdbc.update("INSERT INTO catalog_movie_genres(movie_id,genre_id) VALUES (?,?)", movieId, genreId);
        TmdbSyncQueued old = sync.enqueue(movieId, new TmdbSyncInput(11));
        TmdbSyncQueued current = sync.enqueue(movieId, new TmdbSyncInput(11));
        AtomicInteger requests = new AtomicInteger();
        HttpServer server = tmdbServer(200, "{\"id\":11,\"title\":\"Refreshed\",\"overview\":\"New synopsis\",\"release_date\":\"2014-11-05\"}", requests);
        try {
            CatalogTmdbJobHandler handler = handler(
                    new CatalogTmdbClient("http://127.0.0.1:" + server.getAddress().getPort() + "/3", "test-token"));
            handler.handle(execution(old.jobId()));
            assertThat(requests.get()).isZero();
            handler.handle(execution(current.jobId()));
            assertThat(requests.get()).isEqualTo(1);
            assertThat(jdbc.queryForObject("SELECT title FROM catalog_movies WHERE id = ?", String.class, movieId)).isEqualTo("Refreshed");
            assertThat(jdbc.queryForObject("SELECT synopsis FROM catalog_movies WHERE id = ?", String.class, movieId)).isEqualTo("New synopsis");
            assertThat(jdbc.queryForObject("SELECT release_year FROM catalog_movies WHERE id = ?", Integer.class, movieId)).isEqualTo(2014);
            assertThat(jdbc.queryForObject("SELECT published FROM catalog_movies WHERE id = ?", Boolean.class, movieId)).isTrue();
            assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movie_genres WHERE movie_id = ?", Integer.class, movieId)).isEqualTo(1);
        } finally { server.stop(0); }
    }

    @Test void upstreamFailureAndAdminEditLeaveLastGoodFields() throws Exception {
        UUID movieId = UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,synopsis,published) VALUES (?,?,?,false)", movieId, "Original", "Good data");
        TmdbSyncQueued queued = sync.enqueue(movieId, new TmdbSyncInput(11));
        HttpServer failing = tmdbServer(503, "temporary failure", new AtomicInteger());
        try {
            CatalogTmdbJobHandler handler = handler(
                    new CatalogTmdbClient("http://127.0.0.1:" + failing.getAddress().getPort() + "/3", "test-token"));
            for (int attempt = 1; attempt <= 3; attempt++) {
                JobExecution retry = new JobExecution(queued.jobId(), "catalog.tmdb-sync",
                        jdbc.queryForObject("SELECT payload::text FROM platform_jobs WHERE id = ?", String.class, queued.jobId()), attempt);
                assertThatThrownBy(() -> handler.handle(retry)).isInstanceOf(Exception.class);
            }
            assertThat(jdbc.queryForObject("SELECT title FROM catalog_movies WHERE id = ?", String.class, movieId)).isEqualTo("Original");
        } finally { failing.stop(0); }
        mvc.perform(put("/api/v1/admin/movies/" + movieId).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Editor title\",\"synopsis\":\"Edited\",\"published\":false,\"genreIds\":[]}"))
                .andExpect(status().isOk());
        AtomicInteger requests = new AtomicInteger();
        HttpServer succeeding = tmdbServer(200, "{\"id\":11,\"title\":\"Stale\",\"overview\":\"Old\",\"release_date\":\"2014-11-05\"}", requests);
        try {
            handler(new CatalogTmdbClient(
                    "http://127.0.0.1:" + succeeding.getAddress().getPort() + "/3", "test-token"))
                    .handle(execution(queued.jobId()));
            assertThat(requests.get()).isZero();
            assertThat(jdbc.queryForObject("SELECT title FROM catalog_movies WHERE id = ?", String.class, movieId)).isEqualTo("Editor title");
        } finally { succeeding.stop(0); }
    }

    private JobExecution execution(UUID jobId) {
        return new JobExecution(jobId, "catalog.tmdb-sync",
                jdbc.queryForObject("SELECT payload::text FROM platform_jobs WHERE id = ?", String.class, jobId), 1);
    }

    private HttpServer tmdbServer(int status, String body, AtomicInteger requests) throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/3/movie/11", exchange -> {
            requests.incrementAndGet();
            byte[] data = body.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, data.length);
            try (var output = exchange.getResponseBody()) { output.write(data); }
        });
        server.start();
        return server;
    }

    private String account(String email, String role) throws Exception {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,?,?,true)", id, email,
                "{bcrypt}" + new BCryptPasswordEncoder(4).encode("A-long-test-password-42"), role);
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,1,?)", UUID.randomUUID(), id, role);
        String response = mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"A-long-test-password-42\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("accessToken").asText();
    }

    private RequestPostProcessor csrf() throws Exception {
        var result = mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
        Cookie cookie = result.getResponse().getCookie("movie-csrf");
        String token = json.readTree(result.getResponse().getContentAsString()).get("token").asText();
        return request -> { request.setCookies(cookie); request.addHeader("X-CSRF-TOKEN", token); return request; };
    }
}
