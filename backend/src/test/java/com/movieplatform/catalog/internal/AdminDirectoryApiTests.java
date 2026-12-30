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
class AdminDirectoryApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired JsonMapper json;
    private String admin;
    private String viewer;

    @BeforeEach void clean() throws Exception {
        jdbc.execute("TRUNCATE catalog_tmdb_series_imports, catalog_list_movies, catalog_lists, catalog_movie_genres, catalog_episodes, catalog_seasons, catalog_movies, catalog_genres, identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts, platform_jobs");
        var rateKeys = redis.keys("movie:auth:*");
        if (rateKeys != null && !rateKeys.isEmpty()) redis.delete(rateKeys);
        admin = account("admin@example.com", "ADMIN");
        viewer = account("viewer@example.com", "VIEWER");
    }

    @Test void userDirectoryIsAdminOnlyBoundedAndSafe() throws Exception {
        mvc.perform(get("/api/v1/admin/users")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + viewer)).andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.items.length()").value(2));
        for (String[] invalid : new String[][]{{"limit","0"},{"limit","51"},{"before","bad"},{"before",UUID.randomUUID().toString()},
                {"role","OWNER"},{"verified","yes"},{"q","x".repeat(101)}}) {
            mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin).param(invalid[0], invalid[1]))
                    .andExpect(status().isBadRequest());
        }
        String body = mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin))
                .andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("password", "token", "session", "ipAddress");
        assertThat(json.readTree(body).get("items").get(0).size()).isEqualTo(6);
    }

    @Test void usersUseStableKeysetsAndLiteralPrimaryProfileFilters() throws Exception {
        UUID low = UUID.fromString("00000000-0000-0000-0000-000000000001");
        UUID high = UUID.fromString("00000000-0000-0000-0000-000000000002");
        for (UUID id : java.util.List.of(low, high)) {
            jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,created_at) VALUES (?,?,?,'VIEWER',TIMESTAMPTZ '2030-01-01 00:00:00Z')", id, id + "@example.com", "hidden-hash");
        }
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,2,?)",UUID.randomUUID(),high,"Literal_%");
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,3,?)",UUID.randomUUID(),high,"SecondaryOnly");
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin).param("limit","1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(high.toString()))
                .andExpect(jsonPath("$.nextCursor").value(high.toString()));
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin).param("limit","1").param("before",high.toString()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(low.toString()))
                .andExpect(jsonPath("$.items[0].name").isEmpty());
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin).param("q","  _%  ").param("role","VIEWER").param("verified","false"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.items[0].name").value("Literal_%"));
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin).param("q","secondaryonly"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(0));
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin).param("q","ADMIN@EXAMPLE").param("verified","true"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin).param("q","\uD83D\uDE00".repeat(100)))
                .andExpect(status().isOk());
    }

    @Test void userDetailsExposeOnlySafeProfilesAndLatestTenAuditEvents() throws Exception {
        UUID id = jdbc.queryForObject("SELECT id FROM identity_accounts WHERE email='viewer@example.com'", UUID.class);
        for (int n=0;n<12;n++) jdbc.update("INSERT INTO identity_audit_log(id,account_id,event,created_at) VALUES (?,?,'PROFILE_RENAMED',TIMESTAMPTZ '2030-01-01 00:00:00Z' + ? * INTERVAL '1 second')",UUID.randomUUID(),id,n);
        mvc.perform(get("/api/v1/admin/users/"+id)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/admin/users/"+id).header("Authorization", "Bearer " + viewer)).andExpect(status().isForbidden());
        String body=mvc.perform(get("/api/v1/admin/users/"+id).header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.profiles[0].name").value("VIEWER"))
                .andExpect(jsonPath("$.recentActivity.length()").value(10))
                .andExpect(jsonPath("$.recentActivity[0].createdAt").value("2030-01-01T00:00:11Z"))
                .andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("password", "token", "session", "profileId", "accountId", "ipAddress");
        assertThat(json.readTree(body).size()).isEqualTo(8);
        assertThat(json.readTree(body).get("recentActivity").get(0).size()).isEqualTo(2);
        mvc.perform(get("/api/v1/admin/users/"+UUID.randomUUID()).header("Authorization", "Bearer " + admin)).andExpect(status().isNotFound());
    }

    @Test void defaultPageIsTwentyAndFilteredEndCursorIsNull() throws Exception {
        for (int n=0;n<22;n++) jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role) VALUES (?,?,?,'VIEWER')", UUID.randomUUID(),"page"+n+"@example.com","hidden-hash");
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(20))
                .andExpect(jsonPath("$.nextCursor").isNotEmpty());
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin).param("role","ADMIN"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.nextCursor").isEmpty());
        mvc.perform(get("/api/v1/admin/users").header("Authorization", "Bearer " + admin).param("limit","50"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(24))
                .andExpect(jsonPath("$.nextCursor").isEmpty());
    }

    @Test void genreUsageCountsAllAssignmentsAndDeletionRetainsForeignKeyAuthority() throws Exception {
        String id=genre("Drama");
        mvc.perform(get("/api/v1/admin/genres/"+id+"/usage")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/admin/genres/"+id+"/usage").header("Authorization", "Bearer " + viewer)).andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/admin/genres/"+id+"/usage").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store")).andExpect(jsonPath("$.associatedContentCount").value(0));
        movie("Draft",false,id); movie("Published",true,id);
        mvc.perform(get("/api/v1/admin/genres/"+id+"/usage").header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Drama")).andExpect(jsonPath("$.associatedContentCount").value(2));
        mvc.perform(delete("/api/v1/admin/genres/"+id).with(csrf()).header("Authorization", "Bearer " + admin)).andExpect(status().isConflict());
        mvc.perform(get("/api/v1/admin/genres/"+UUID.randomUUID()+"/usage").header("Authorization", "Bearer " + admin)).andExpect(status().isNotFound());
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
