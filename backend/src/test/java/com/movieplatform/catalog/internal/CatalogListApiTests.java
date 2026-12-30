package com.movieplatform.catalog.internal;

import com.movieplatform.TestcontainersConfiguration;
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

import java.util.Map;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class CatalogListApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @Autowired CatalogListStore lists;
    private String admin;
    private String viewer;

    @BeforeEach void clean() throws Exception {
        jdbc.execute("TRUNCATE catalog_list_movies, catalog_lists, catalog_movie_genres, catalog_episodes, catalog_seasons, catalog_movies, catalog_genres, identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts, platform_jobs CASCADE");
        admin = account("list-admin+" + UUID.randomUUID() + "@example.com", "ADMIN");
        viewer = account("list-viewer+" + UUID.randomUUID() + "@example.com", "VIEWER");
    }

    @Test void onlyAdminCanCreateAndPublishedListHidesDraftMovies() throws Exception {
        String published = movie("Visible", true);
        String draft = movie("Secret", false);
        String body = listInput("featured", "Featured", true, published, draft);
        mvc.perform(post("/api/v1/admin/lists").with(csrf()).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/admin/lists").with(csrf()).header("Authorization", "Bearer " + viewer)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/lists").header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isForbidden());
        String created = mvc.perform(post("/api/v1/admin/lists").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isCreated())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(created).get("movieIds").size()).isEqualTo(2);
        mvc.perform(get("/api/v1/lists/featured")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "public, max-age=60"))
                .andExpect(jsonPath("$.movies.length()").value(1))
                .andExpect(jsonPath("$.movies[0].title").value("Visible"));
        mvc.perform(get("/api/v1/lists")).andExpect(jsonPath("$.items[0].slug").value("featured"));
    }

    @Test void failedReplacementKeepsMetadataAndMembership() throws Exception {
        String movie = movie("First", true);
        String created = mvc.perform(post("/api/v1/admin/lists").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(listInput("picks", "Picks", true, movie)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = json.readTree(created).get("id").asText();
        mvc.perform(put("/api/v1/admin/lists/" + id).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(listInput("changed", "Changed", true, UUID.randomUUID().toString())))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/admin/lists/" + id).header("Authorization", "Bearer " + admin))
                .andExpect(jsonPath("$.slug").value("picks"))
                .andExpect(jsonPath("$.movieIds[0]").value(movie));
    }

    @Test void publicPageSkipsDraftListsAndRejectsHiddenCursor() throws Exception {
        String first = list("first", true);
        String second = list("second", true);
        String draft = list("hidden", false);
        jdbc.update("UPDATE catalog_lists SET created_at = TIMESTAMPTZ '2026-01-01 00:00:00+00' WHERE id = ?", UUID.fromString(first));
        jdbc.update("UPDATE catalog_lists SET created_at = TIMESTAMPTZ '2026-01-02 00:00:00+00' WHERE id = ?", UUID.fromString(second));
        jdbc.update("UPDATE catalog_lists SET created_at = TIMESTAMPTZ '2026-01-03 00:00:00+00' WHERE id = ?", UUID.fromString(draft));
        mvc.perform(get("/api/v1/lists").param("limit", "1")).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].slug").value("second"))
                .andExpect(jsonPath("$.nextCursor").value(second));
        mvc.perform(get("/api/v1/lists").param("limit", "1").param("before", second))
                .andExpect(jsonPath("$.items[0].slug").value("first"));
        mvc.perform(get("/api/v1/lists").param("before", draft)).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/lists").param("limit", "51")).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/lists/hidden")).andExpect(status().isNotFound());
    }

    @Test void duplicateSlugAndDuplicateMovieIdsAreRejected() throws Exception {
        list("popular", false);
        mvc.perform(post("/api/v1/admin/lists").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(listInput("popular", "Again", true)))
                .andExpect(status().isConflict());
        String movie = movie("Only", true);
        mvc.perform(post("/api/v1/admin/lists").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(listInput("duplicates", "Duplicates", true, movie, movie)))
                .andExpect(status().isBadRequest());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_lists", Integer.class)).isEqualTo(1);
        mvc.perform(post("/api/v1/admin/lists").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(listInput("Bad Slug", "Invalid", true)))
                .andExpect(status().isBadRequest());
    }

    @Test void adminCanReplaceAndDeleteAList() throws Exception {
        String first = movie("First", true);
        String second = movie("Second", true);
        String id = list("picks", true, first);
        mvc.perform(put("/api/v1/admin/lists/" + id).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(listInput("updated-picks", "Updated picks", true, second, first)))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.movieIds[0]").value(second));
        mvc.perform(get("/api/v1/admin/lists/" + id).header("Authorization", "Bearer " + admin))
                .andExpect(jsonPath("$.name").value("Updated picks"));
        mvc.perform(get("/api/v1/lists/updated-picks"))
                .andExpect(jsonPath("$.movies[0].title").value("Second"))
                .andExpect(jsonPath("$.movies[1].title").value("First"));
        mvc.perform(delete("/api/v1/admin/lists/" + id).with(csrf()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/lists/updated-picks")).andExpect(status().isNotFound());
    }

    @Test void unpublishingMovieImmediatelyRemovesItFromPublicList() throws Exception {
        String movie = movie("Initially visible", true);
        list("picks", true, movie);
        mvc.perform(get("/api/v1/lists/picks")).andExpect(jsonPath("$.movies.length()").value(1));
        jdbc.update("UPDATE catalog_movies SET published = false WHERE id = ?", UUID.fromString(movie));
        mvc.perform(get("/api/v1/lists/picks")).andExpect(jsonPath("$.movies.length()").value(0));
    }

    @Test void concurrentReplacementsNeverMixMetadataAndMembership() throws Exception {
        UUID movieA = UUID.fromString(movie("First", true));
        UUID movieB = UUID.fromString(movie("Second", true));
        UUID listId = UUID.fromString(list("picks", true, movieA.toString()));
        CyclicBarrier start = new CyclicBarrier(2);
        Callable<CatalogListAdmin> first = () -> {
            start.await();
            return lists.replace(listId, new CatalogListInput("picks", "First edit", "A", true, List.of(movieA)));
        };
        Callable<CatalogListAdmin> second = () -> {
            start.await();
            return lists.replace(listId, new CatalogListInput("picks", "Second edit", "B", true, List.of(movieB)));
        };
        try (var workers = Executors.newFixedThreadPool(2)) {
            for (var result : workers.invokeAll(List.of(first, second))) result.get();
        }
        CatalogListAdmin current = lists.adminList(listId);
        if (current.name().equals("First edit")) {
            assertThat(current.description()).isEqualTo("A");
            assertThat(current.movieIds()).containsExactly(movieA);
        } else {
            assertThat(current.name()).isEqualTo("Second edit");
            assertThat(current.description()).isEqualTo("B");
            assertThat(current.movieIds()).containsExactly(movieB);
        }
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

    private String movie(String title, boolean published) throws Exception {
        String body = json.writeValueAsString(Map.of("title", title, "synopsis", "A film", "published", published, "genreIds", new String[0]));
        String response = mvc.perform(post("/api/v1/admin/movies").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("id").asText();
    }

    private String list(String slug, boolean published, String... movies) throws Exception {
        String response = mvc.perform(post("/api/v1/admin/lists").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(listInput(slug, slug, published, movies)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("id").asText();
    }

    private String listInput(String slug, String name, boolean published, String... movies) {
        return json.writeValueAsString(Map.of("slug", slug, "name", name, "description", "A curated list", "published", published, "movieIds", movies));
    }

    private RequestPostProcessor csrf() throws Exception {
        var result = mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
        Cookie cookie = result.getResponse().getCookie("movie-csrf");
        String token = json.readTree(result.getResponse().getContentAsString()).get("token").asText();
        return request -> { request.setCookies(cookie); request.addHeader("X-CSRF-TOKEN", token); return request; };
    }
}
