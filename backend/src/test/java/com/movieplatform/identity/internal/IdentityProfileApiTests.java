package com.movieplatform.identity.internal;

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
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class IdentityProfileApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired IdentityAccounts accounts;
    @Autowired JsonMapper json;

    @BeforeEach void clean() {
        jdbc.execute("TRUNCATE identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts, platform_jobs");
        redis.getConnectionFactory().getConnection().serverCommands().flushDb();
    }

    @Test void bearerAndCsrfAreRequiredAndPrivateResponsesAreUncached() throws Exception {
        accounts.createViewer("owner@example.com", IdentityAccountsTests.PASSWORD, "First");
        String bearer=login("owner@example.com");
        mvc.perform(get("/api/v1/profiles")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/profiles").header("Authorization","Bearer "+bearer))
                .andExpect(status().isOk()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$[0].name").value("First"));
        mvc.perform(post("/api/v1/profiles").header("Authorization","Bearer "+bearer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Second\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/profiles").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Second\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/profiles").with(csrf()).header("Authorization","Bearer "+bearer)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\" \"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_profiles",Integer.class)).isEqualTo(1);
    }

    @Test void ownedCrudAndCrossAccountDenialKeepOneToThreeProfiles() throws Exception {
        accounts.createViewer("owner@example.com", IdentityAccountsTests.PASSWORD, "First");
        accounts.createViewer("other@example.com", IdentityAccountsTests.PASSWORD, "Private");
        String owner=login("owner@example.com");
        String other=login("other@example.com");
        String foreignId=json.readTree(mvc.perform(get("/api/v1/profiles").header("Authorization","Bearer "+other))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get(0).get("id").asText();
        String created=mvc.perform(post("/api/v1/profiles").with(csrf()).header("Authorization","Bearer "+owner)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\" Cinema \"}"))
                .andExpect(status().isCreated()).andExpect(header().string("Cache-Control","no-store"))
                .andExpect(jsonPath("$.name").value("Cinema")).andReturn().getResponse().getContentAsString();
        String ownId=json.readTree(created).get("id").asText();
        mvc.perform(patch("/api/v1/profiles/"+foreignId).with(csrf()).header("Authorization","Bearer "+owner)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Stolen\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(delete("/api/v1/profiles/"+foreignId).with(csrf()).header("Authorization","Bearer "+owner))
                .andExpect(status().isNotFound());
        mvc.perform(patch("/api/v1/profiles/"+ownId).with(csrf()).header("Authorization","Bearer "+owner)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Family\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Family"));
        String third=mvc.perform(post("/api/v1/profiles").with(csrf()).header("Authorization","Bearer "+owner)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Third\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String thirdId=json.readTree(third).get("id").asText();
        mvc.perform(post("/api/v1/profiles").with(csrf()).header("Authorization","Bearer "+owner)
                .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Fourth\"}"))
                .andExpect(status().isBadRequest());
        mvc.perform(delete("/api/v1/profiles/"+ownId).with(csrf()).header("Authorization","Bearer "+owner))
                .andExpect(status().isNoContent());
        mvc.perform(delete("/api/v1/profiles/"+ownId).with(csrf()).header("Authorization","Bearer "+owner))
                .andExpect(status().isNotFound());
        assertThat(json.readTree(mvc.perform(get("/api/v1/profiles").header("Authorization","Bearer "+owner))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).size()).isEqualTo(2);
        mvc.perform(delete("/api/v1/profiles/"+thirdId).with(csrf()).header("Authorization","Bearer "+owner))
                .andExpect(status().isNoContent());
        String firstId=json.readTree(mvc.perform(get("/api/v1/profiles").header("Authorization","Bearer "+owner))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get(0).get("id").asText();
        mvc.perform(delete("/api/v1/profiles/"+firstId).with(csrf()).header("Authorization","Bearer "+owner))
                .andExpect(status().isBadRequest());
        assertThat(json.readTree(mvc.perform(get("/api/v1/profiles").header("Authorization","Bearer "+other))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get(0).get("id").asText()).isEqualTo(foreignId);
    }

    private String login(String email) throws Exception {
        String body=json.writeValueAsString(java.util.Map.of("email",email,"password",IdentityAccountsTests.PASSWORD));
        String response=mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        return json.readTree(response).get("accessToken").asText();
    }

    private RequestPostProcessor csrf() throws Exception {
        var result=mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
        Cookie cookie=result.getResponse().getCookie("movie-csrf");
        String value=json.readTree(result.getResponse().getContentAsString()).get("token").asText();
        return request -> { request.setCookies(cookie); request.addHeader("X-CSRF-TOKEN",value); return request; };
    }
}
