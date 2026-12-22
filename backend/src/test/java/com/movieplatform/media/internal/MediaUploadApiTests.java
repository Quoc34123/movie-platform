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

    @Test void multipartEndpointsEnforceAdminCsrfAndFingerprint() throws Exception {
        String route="/api/v1/admin/media/uploads/multipart";
        String payload=json.writeValueAsString(Map.of("movieId",movie,"bytes",4,"contentType","video/mp4","sourceFingerprint","a".repeat(64)));
        mvc.perform(post(route).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isUnauthorized());
        mvc.perform(post(route).with(csrf()).header("Authorization","Bearer "+viewer).contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isForbidden());
        mvc.perform(post(route).header("Authorization","Bearer "+admin).contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isForbidden());
        when(objects.beginMultipart(anyString(),anyString(),anyString())).thenReturn("provider-id");
        when(objects.listParts(anyString(),anyString())).thenReturn(java.util.List.of());
        when(objects.grantPart(anyString(),anyString(),anyInt(),anyLong(),any())).thenReturn(new SignedUpload("https://storage.example.test/part",Map.of("content-length","4")));
        String body=mvc.perform(post(route).with(csrf()).header("Authorization","Bearer "+admin).contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isCreated()).andExpect(header().string("Cache-Control","no-store")).andExpect(jsonPath("$.asset.uploadMode").value("MULTIPART"))
                .andExpect(jsonPath("$.parts[0].bytes").value(4)).andReturn().getResponse().getContentAsString();
        String id=json.readTree(body).get("asset").get("id").asText();
        String refresh="/api/v1/admin/media/assets/"+id+"/multipart";
        mvc.perform(post(refresh).with(csrf()).header("Authorization","Bearer "+admin).contentType(MediaType.APPLICATION_JSON).content("{\"sourceFingerprint\":\""+"b".repeat(64)+"\"}"))
                .andExpect(status().isConflict());
        mvc.perform(post(refresh+"/complete").header("Authorization","Bearer "+admin)).andExpect(status().isForbidden());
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

    @Test void deletingAnAssetRequiresAdminAndCsrfAndReturnsAnIdempotentTombstone() throws Exception {
        var grant=mvc.perform(post("/api/v1/admin/media/uploads").with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content(input())).andExpect(status().isCreated()).andReturn();
        String id=json.readTree(grant.getResponse().getContentAsString()).get("asset").get("id").asText();
        String route="/api/v1/admin/media/assets/"+id;

        mvc.perform(delete(route).with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(delete(route).header("Authorization","Bearer "+viewer).with(csrf())).andExpect(status().isForbidden());
        mvc.perform(delete(route).header("Authorization","Bearer "+admin)).andExpect(status().isForbidden());
        mvc.perform(delete(route).header("Authorization","Bearer "+admin).with(csrf()))
                .andExpect(status().isAccepted()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.state").value("deleting"));
        mvc.perform(delete(route).header("Authorization","Bearer "+admin).with(csrf()))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.state").value("deleting"));
        mvc.perform(delete("/api/v1/admin/media/assets/"+UUID.randomUUID()).header("Authorization","Bearer "+admin).with(csrf()))
                .andExpect(status().isNotFound());
    }

    @Test void libraryRequiresAdminValidatesFiltersAndReturnsOnlyPrivateMetadata() throws Exception {
        mvc.perform(get("/api/v1/admin/media/assets")).andExpect(status().isUnauthorized())
                .andExpect(header().string("Cache-Control","no-store"));
        mvc.perform(get("/api/v1/admin/media/assets").header("Authorization","Bearer "+viewer)).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/admin/media/uploads").with(csrf()).header("Authorization","Bearer "+admin)
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("movieId",movie,"bytes",4,"contentType","video/mp4","fileName","\u6620\u753b \uD83C\uDFAC.mp4"))))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.asset.fileName").value("\u6620\u753b \uD83C\uDFAC.mp4"))
                .andReturn();
        clearInvocations(objects);
        mvc.perform(get("/api/v1/admin/media/assets").param("movieId",movie.toString()).param("q"," \u6620\u753b ").header("Authorization","Bearer "+admin))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.items[0].fileName").value("\u6620\u753b \uD83C\uDFAC.mp4"))
                .andExpect(jsonPath("$.items[0].objectKey").doesNotExist()).andExpect(jsonPath("$.items[0].uploadUrl").doesNotExist())
                .andExpect(jsonPath("$.items[0].manifest").doesNotExist()).andExpect(jsonPath("$.items[0].token").doesNotExist())
                .andExpect(jsonPath("$.nextCursor").isEmpty());
        verifyNoInteractions(objects);
        for(var entry: Map.of("limit","51","before","invalid","movieId","invalid","kind","IMAGE","state","unknown","q","a".repeat(101)).entrySet())
            mvc.perform(get("/api/v1/admin/media/assets").param(entry.getKey(),entry.getValue()).header("Authorization","Bearer "+admin))
                    .andExpect(status().isBadRequest()).andExpect(header().string("Cache-Control","no-store"));
        mvc.perform(get("/api/v1/admin/media/assets").param("before",UUID.randomUUID().toString()).header("Authorization","Bearer "+admin))
                .andExpect(status().isBadRequest());
    }

    @Test void libraryDefaultAndCursorPagesAreBounded() throws Exception {
        for(int n=0;n<21;n++) jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,expected_bytes,content_type,object_key) VALUES (?,?,?,4,'video/mp4',?)",
                UUID.randomUUID(),movie,UUID.randomUUID(),"fixture/"+UUID.randomUUID());
        var response=mvc.perform(get("/api/v1/admin/media/assets").param("movieId",movie.toString()).header("Authorization","Bearer "+admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(20))
                .andReturn().getResponse().getContentAsString();
        String cursor=json.readTree(response).get("nextCursor").asText();
        mvc.perform(get("/api/v1/admin/media/assets").param("movieId",movie.toString()).param("before",cursor).header("Authorization","Bearer "+admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.nextCursor").isEmpty());
        mvc.perform(get("/api/v1/admin/media/assets").param("movieId",movie.toString()).param("limit","50").header("Authorization","Bearer "+admin))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(21)).andExpect(jsonPath("$.nextCursor").isEmpty());
        verify(objects,never()).head(anyString());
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
