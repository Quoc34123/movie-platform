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
import java.util.Map;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class IdentityEmailApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired EmailCipher cipher;
    @Autowired IdentityAccounts accounts;
    @Autowired JsonMapper json;
    @BeforeEach void clean() {
        jdbc.execute("TRUNCATE identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts, platform_jobs");
        redis.getConnectionFactory().getConnection().serverCommands().flushDb();
    }
    @Test void forgotIsGenericAndPrivateForExistingAndAbsentAccountsAndUsesSharedLimit() throws Exception {
        accounts.createViewer("viewer@example.com",IdentityAccountsTests.PASSWORD,"Viewer");
        String first=mvc.perform(post("/api/v1/auth/password/forgot").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"viewer@example.com\"}"))
                .andExpect(status().isAccepted()).andExpect(header().string("Cache-Control","no-store")).andReturn().getResponse().getContentAsString();
        String absent=mvc.perform(post("/api/v1/auth/password/forgot").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"absent@example.com\"}"))
                .andExpect(status().isAccepted()).andReturn().getResponse().getContentAsString();
        assertThat(first).isEqualTo(absent).doesNotContain("token","viewer@example.com");
        mvc.perform(post("/api/v1/auth/verification/resend").contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"viewer@example.com\"}"))
                .andExpect(status().isForbidden());
        for(int i=0;i<4;i++) mvc.perform(post("/api/v1/auth/verification/resend").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"viewer@example.com\"}"))
                .andExpect(status().isAccepted());
        mvc.perform(post("/api/v1/auth/password/forgot").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"VIEWER@example.com\"}"))
                .andExpect(status().isTooManyRequests());
    }
    @Test void confirmResetAndOldBearerPasswordDenialAreRealHttpFlows() throws Exception {
        mvc.perform(post("/api/v1/auth/register").with(csrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"viewer@example.com\",\"password\":\"A-long-test-password-42\",\"name\":\"Viewer\"}"))
                .andExpect(status().isAccepted());
        String verify=token("VERIFY");
        mvc.perform(post("/api/v1/auth/verification/confirm").with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("token",verify))))
                .andExpect(status().isNoContent());
        mvc.perform(post("/api/v1/auth/verification/confirm").with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("token",verify))))
                .andExpect(status().isBadRequest());
        String login=mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"viewer@example.com\",\"password\":\"A-long-test-password-42\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String bearer=json.readTree(login).get("accessToken").asText();
        mvc.perform(get("/api/v1/auth/me").header("Authorization","Bearer "+bearer)).andExpect(jsonPath("$.emailVerified").value(true));
        mvc.perform(post("/api/v1/auth/password/forgot").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"viewer@example.com\"}"))
                .andExpect(status().isAccepted());
        String reset=token("RESET");
        mvc.perform(post("/api/v1/auth/password/reset").with(csrf()).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(Map.of("token",reset,"password","New-password-value-42"))))
                .andExpect(status().isNoContent()).andExpect(header().string("Cache-Control","no-store"));
        mvc.perform(get("/api/v1/auth/me").header("Authorization","Bearer "+bearer)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"viewer@example.com\",\"password\":\"A-long-test-password-42\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/login").with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"viewer@example.com\",\"password\":\"New-password-value-42\"}"))
                .andExpect(status().isOk());
    }
    private String token(String purpose) {
        UUID id=jdbc.queryForObject("SELECT id FROM identity_email_tokens WHERE purpose=? AND used_at IS NULL",UUID.class,purpose);
        return cipher.open(id,jdbc.queryForObject("SELECT encrypted_token FROM identity_email_deliveries WHERE token_id=?",String.class,id));
    }
    private RequestPostProcessor csrf() throws Exception {
        var result=mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
        Cookie cookie=result.getResponse().getCookie("movie-csrf"); String value=json.readTree(result.getResponse().getContentAsString()).get("token").asText();
        return request -> { request.setCookies(cookie); request.addHeader("X-CSRF-TOKEN",value); return request; };
    }
}
