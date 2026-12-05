package com.movieplatform.catalog.internal;

import com.movieplatform.TestcontainersConfiguration;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.json.JsonMapper;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class CatalogApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired JsonMapper json;
    private String admin;
    private String viewer;

    @BeforeEach void clean() throws Exception {
        jdbc.execute("TRUNCATE catalog_list_movies, catalog_lists, catalog_movie_genres, catalog_movies, catalog_genres, identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts, platform_jobs");
        var rateKeys = redis.keys("movie:auth:*");
        if (rateKeys != null && !rateKeys.isEmpty()) redis.delete(rateKeys);
        admin = account("admin@example.com", "ADMIN");
        viewer = account("viewer@example.com", "VIEWER");
    }

    @Test void onlyAdminCanWriteAndDraftsStayPrivateUntilPublished() throws Exception {
        mvc.perform(get("/api/v1/movies")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "public, max-age=60"));
        mvc.perform(post("/api/v1/admin/genres").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Sci-Fi\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/admin/genres").with(csrf()).header("Authorization", "Bearer " + viewer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Sci-Fi\"}")).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/genres").header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Sci-Fi\"}")).andExpect(status().isForbidden());

        String genre = genre("Sci-Fi");
        String movie = movie("Interstellar", false, genre);
        mvc.perform(get("/api/v1/admin/movies/" + movie).header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(get("/api/v1/movies")).andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/movies/" + movie)).andExpect(status().isNotFound());

        mvc.perform(put("/api/v1/admin/movies/" + movie).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(movieInput("Interstellar", true, genre)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.published").value(true));
        mvc.perform(get("/api/v1/movies/" + movie)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "public, max-age=60"))
                .andExpect(jsonPath("$.genres[0].name").value("Sci-Fi"));
    }

    @Test void unknownGenreCannotPartiallyReplaceMovieAndInUseGenreCannotBeDeleted() throws Exception {
        String genre = genre("Drama");
        String movie = movie("Original", true, genre);
        mvc.perform(put("/api/v1/admin/movies/" + movie).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(movieInput("Changed", true, UUID.randomUUID().toString())))
                .andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/movies/" + movie)).andExpect(jsonPath("$.title").value("Original"))
                .andExpect(jsonPath("$.genres[0].name").value("Drama"));
        mvc.perform(delete("/api/v1/admin/genres/" + genre).with(csrf()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isConflict());
        mvc.perform(post("/api/v1/admin/genres").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"drama\"}"))
                .andExpect(status().isConflict());
    }

    @Test void publicKeysetSkipsDraftsAndRejectsHiddenCursor() throws Exception {
        String first = movie("First", true);
        String second = movie("Second", true);
        String third = movie("Third", true);
        String draft = movie("Draft", false);
        jdbc.update("UPDATE catalog_movies SET created_at = TIMESTAMPTZ '2026-01-01 00:00:00+00' WHERE id = ?", UUID.fromString(first));
        jdbc.update("UPDATE catalog_movies SET created_at = TIMESTAMPTZ '2026-01-02 00:00:00+00' WHERE id = ?", UUID.fromString(second));
        jdbc.update("UPDATE catalog_movies SET created_at = TIMESTAMPTZ '2026-01-03 00:00:00+00' WHERE id = ?", UUID.fromString(third));
        jdbc.update("UPDATE catalog_movies SET created_at = TIMESTAMPTZ '2026-01-04 00:00:00+00' WHERE id = ?", UUID.fromString(draft));
        String page = mvc.perform(get("/api/v1/movies").param("limit", "2")).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].title").value("Third"))
                .andExpect(jsonPath("$.items[1].title").value("Second"))
                .andReturn().getResponse().getContentAsString();
        String cursor = json.readTree(page).get("nextCursor").asText();
        assertThat(cursor).isEqualTo(second);
        mvc.perform(get("/api/v1/movies").param("limit", "2").param("before", cursor))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].title").value("First"))
                .andExpect(jsonPath("$.nextCursor").isEmpty());
        mvc.perform(get("/api/v1/movies").param("before", draft)).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/movies").param("limit", "51")).andExpect(status().isBadRequest());
    }

    @Test void adminCanRenameAndDeleteGenresAndMoviesWithoutLeakingDrafts() throws Exception {
        String genre = genre("Comedy");
        mvc.perform(put("/api/v1/admin/genres/" + genre).with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Adventure\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Adventure"));
        String movie = movie("Hidden title", false, genre);
        mvc.perform(get("/api/v1/admin/movies").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].title").value("Hidden title"));
        mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + viewer))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/api/v1/admin/movies/" + movie).with(csrf()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/v1/admin/genres/" + genre).with(csrf()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/admin/movies/" + movie).header("Authorization", "Bearer " + admin))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test void rejectsMalformedMoviesWithoutWritingRows() throws Exception {
        mvc.perform(post("/api/v1/admin/movies").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"   \",\"synopsis\":\"A film\",\"published\":true,\"genreIds\":[]}"))
                .andExpect(status().isBadRequest());
        mvc.perform(post("/api/v1/admin/movies").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\":\"Future\",\"synopsis\":\"A film\",\"releaseYear\":2200,\"published\":true,\"genreIds\":[]}"))
                .andExpect(status().isBadRequest());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM catalog_movies", Integer.class)).isZero();
    }

    @Test void genrePagesUseBoundedNameAndIdCursor() throws Exception {
        genre("Action");
        String drama = genre("Drama");
        genre("Sci-Fi");
        String firstPage = mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + admin)
                .param("limit", "2")).andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].name").value("Action"))
                .andExpect(jsonPath("$.items[1].name").value("Drama"))
                .andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(firstPage).get("nextCursor").asText()).isEqualTo(drama);
        mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + admin)
                .param("limit", "2").param("after", drama))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].name").value("Sci-Fi"))
                .andExpect(jsonPath("$.nextCursor").isEmpty());
        mvc.perform(get("/api/v1/admin/genres").header("Authorization", "Bearer " + admin)
                .param("limit", "51")).andExpect(status().isBadRequest());
    }

    private String account(String email, String role) throws Exception {
        UUID id = UUID.randomUUID();
        String password = "{bcrypt}" + new BCryptPasswordEncoder(4).encode("A-long-test-password-42");
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,?,?,true)", id, email, password, role);
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,1,?)", UUID.randomUUID(), id, role);
        String response = mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"A-long-test-password-42\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("accessToken").asText();
    }

    private String genre(String name) throws Exception {
        String response = mvc.perform(post("/api/v1/admin/genres").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"" + name + "\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("id").asText();
    }

    private String movie(String title, boolean published, String... genres) throws Exception {
        String response = mvc.perform(post("/api/v1/admin/movies").with(csrf()).header("Authorization", "Bearer " + admin)
                .contentType(MediaType.APPLICATION_JSON).content(movieInput(title, published, genres)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("id").asText();
    }

    private String movieInput(String title, boolean published, String... genres) throws Exception {
        return json.writeValueAsString(java.util.Map.of("title", title, "synopsis", "A film.", "published", published, "genreIds", genres));
    }

    private RequestPostProcessor csrf() throws Exception {
        var result = mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
        Cookie cookie = result.getResponse().getCookie("movie-csrf");
        String token = json.readTree(result.getResponse().getContentAsString()).get("token").asText();
        return request -> { request.setCookies(cookie); request.addHeader("X-CSRF-TOKEN", token); return request; };
    }
}
