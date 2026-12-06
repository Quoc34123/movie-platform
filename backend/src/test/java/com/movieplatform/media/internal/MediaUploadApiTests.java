package com.movieplatform.media.internal;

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
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.json.JsonMapper;

import java.util.Map;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class MediaUploadApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired JsonMapper json;
    @MockitoBean MediaS3ObjectStore objects;
    UUID movie;
    String admin, viewer;

    @BeforeEach void fixtures() throws Exception {
        movie = UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,synopsis,published) VALUES (?,'API Media fixture','',false)", movie);
        admin = account("ADMIN"); viewer = account("VIEWER");
        when(objects.grant(anyString(), anyLong(), anyString(), any())).thenReturn(new SignedUpload("https://storage.example.test/signed-capability", Map.of("if-none-match", "*")));
        when(objects.head(anyString())).thenReturn(new StoredObject(4, "video/mp4", "fixture-etag"));
    }

    @Test void grantsRequireAdminAndCsrfAndAllResponsesArePrivate() throws Exception {
        mvc.perform(post("/api/v1/admin/media/uploads").with(csrf()).contentType(MediaType.APPLICATION_JSON).content(input()))
                .andExpect(status().isUnauthorized()).andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(post("/api/v1/admin/media/uploads").with(csrf()).header("Authorization", "Bearer " + viewer).contentType(MediaType.APPLICATION_JSON).content(input()))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/media/uploads").header("Authorization", "Bearer " + admin).contentType(MediaType.APPLICATION_JSON).content(input()))
                .andExpect(status().isForbidden());
        String body = mvc.perform(post("/api/v1/admin/media/uploads").with(csrf()).header("Authorization", "Bearer " + admin).contentType(MediaType.APPLICATION_JSON).content(input()))
                .andExpect(status().isCreated()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.asset.state").value("pending_upload")).andExpect(jsonPath("$.uploadUrl").value("https://storage.example.test/signed-capability"))
                .andReturn().getResponse().getContentAsString();
        String id = json.readTree(body).get("asset").get("id").asText();
        mvc.perform(get("/api/v1/admin/media/assets/" + id).header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(jsonPath("$.objectKey").doesNotExist()).andExpect(jsonPath("$.uploadUrl").doesNotExist());
        mvc.perform(get("/api/v1/admin/media/assets/" + id).header("Authorization", "Bearer " + viewer)).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/media/assets/" + id + "/complete").header("Authorization", "Bearer " + admin)).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/media/assets/" + id + "/complete").with(csrf()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.state").value("uploaded")).andExpect(header().string("Cache-Control", "no-store"));
    }

    @Test void invalidAndMissingAssetsReturnSafeProblems() throws Exception {
        mvc.perform(post("/api/v1/admin/media/uploads").with(csrf()).header("Authorization", "Bearer " + admin).contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest()).andExpect(header().string("Cache-Control", "no-store"));
        mvc.perform(get("/api/v1/admin/media/assets/" + UUID.randomUUID()).header("Authorization", "Bearer " + admin))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.status").value(404));
        when(objects.grant(anyString(), anyLong(), anyString(), any())).thenThrow(new MediaProblem(503));
        mvc.perform(post("/api/v1/admin/media/uploads").with(csrf()).header("Authorization", "Bearer " + admin).contentType(MediaType.APPLICATION_JSON).content(input()))
                .andExpect(status().isServiceUnavailable()).andExpect(jsonPath("$.detail").value("The service is temporarily unavailable."));
    }

    private String input() throws Exception { return json.writeValueAsString(Map.of("movieId", movie, "bytes", 4, "contentType", "video/mp4")); }
    private String account(String role) throws Exception {
        UUID id = UUID.randomUUID(); String email = id + "@example.com";
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,?,?,true)", id, email,
                "{bcrypt}" + new BCryptPasswordEncoder(4).encode("A-long-test-password-42"), role);
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,1,?)", UUID.randomUUID(), id, role);
        String response = mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("email", email, "password", "A-long-test-password-42"))))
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
