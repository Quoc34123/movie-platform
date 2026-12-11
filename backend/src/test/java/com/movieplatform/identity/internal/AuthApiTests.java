package com.movieplatform.identity.internal;

import com.movieplatform.TestcontainersConfiguration;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production", "movie.identity.cookie-secure=false"})
@AutoConfigureMockMvc
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class AuthApiTests {
    @Autowired MockMvc mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired JsonMapper json;
    @Autowired ObjectProvider<JwtEncoder> encoders;

    @BeforeEach
    void clean() {
        jdbc.execute("TRUNCATE identity_email_deliveries, identity_email_tokens, identity_refresh_tokens, identity_sessions, identity_audit_log, identity_profiles, identity_accounts");
        var keys = redis.keys("movie:auth:*");
        if (keys != null && !keys.isEmpty()) redis.delete(keys);
    }

    @Test
    void registrationIsGenericAndCannotChooseAdminOrVerifiedState() throws Exception {
        String input = "{\"email\":\"viewer@example.com\",\"password\":\"A-long-test-password-42\",\"name\":\"Viewer\",\"role\":\"ADMIN\",\"emailVerified\":true}";
        var first = mvc.perform(post("/api/v1/auth/register").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(input))
                .andExpect(status().isAccepted()).andExpect(header().string("Cache-Control", "no-store")).andReturn();
        var second = mvc.perform(post("/api/v1/auth/register").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(input))
                .andExpect(status().isAccepted()).andReturn();
        assertThat(first.getResponse().getContentAsString()).isEqualTo(second.getResponse().getContentAsString());
        assertThat(jdbc.queryForObject("SELECT role FROM identity_accounts", String.class)).isEqualTo("VIEWER");
        assertThat(jdbc.queryForObject("SELECT email_verified FROM identity_accounts", Boolean.class)).isFalse();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_profiles", Integer.class)).isEqualTo(1);
    }

    @Test
    void realCookieAndMaskedHeaderCsrfWorksWithoutServletSession() throws Exception {
        var csrfResult = mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store")).andReturn();
        var cookie = csrfResult.getResponse().getCookie("movie-csrf");
        assertThat(cookie).isNotNull();
        assertThat(cookie.isHttpOnly()).isTrue();
        assertThat(csrfResult.getRequest().getSession(false)).isNull();
        var payload = body(csrfResult);
        mvc.perform(post("/api/v1/auth/register").cookie(cookie).header("X-CSRF-TOKEN", payload.get("token"))
                .contentType(MediaType.APPLICATION_JSON).content(registration())).andExpect(status().isAccepted());
        mvc.perform(post("/api/v1/auth/login").cookie(cookie).contentType(MediaType.APPLICATION_JSON).content(credentials()))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("ACCESS_DENIED"));
    }

    @Test
    void authenticatedReadsAndWritesKeepCsrfUntilExplicitLogout() throws Exception {
        register();
        var login = login();
        String access = (String) body(login).get("accessToken");
        assertThat(login.getResponse().getCookie("movie-csrf").getMaxAge()).isZero();
        var grant = mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
        Cookie csrf = grant.getResponse().getCookie("movie-csrf");
        String masked = (String) body(grant).get("token");
        for (String name : new String[]{"Kids", "Family"}) {
            var read = mvc.perform(get("/api/v1/auth/me").cookie(csrf).header("Authorization", "Bearer " + access))
                    .andExpect(status().isOk()).andReturn();
            assertThat(read.getResponse().getCookie("movie-csrf")).isNull();
            assertThat(read.getRequest().getSession(false)).isNull();
            mvc.perform(post("/api/v1/profiles").cookie(csrf).header("Authorization", "Bearer " + access)
                    .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"" + name + "\"}"))
                    .andExpect(status().isForbidden());
            var write = mvc.perform(post("/api/v1/profiles").cookie(csrf).header("Authorization", "Bearer " + access)
                    .header("X-CSRF-TOKEN", masked).contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"" + name + "\"}"))
                    .andExpect(status().isCreated()).andReturn();
            assertThat(write.getResponse().getCookie("movie-csrf")).isNull();
            assertThat(write.getRequest().getSession(false)).isNull();
        }
        var logout = mvc.perform(post("/api/v1/auth/logout-all").cookie(csrf).header("Authorization", "Bearer " + access)
                .header("X-CSRF-TOKEN", masked)).andExpect(status().isNoContent()).andReturn();
        assertThat(logout.getResponse().getCookie("movie-csrf").getMaxAge()).isZero();
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + access)).andExpect(status().isUnauthorized());
    }

    @Test
    void loginRotationMeReplayAndLogoutAllUseLiveSessionValidation() throws Exception {
        register();
        var first = login();
        String access = (String) body(first).get("accessToken");
        Cookie refresh = first.getResponse().getCookie("movie-refresh");
        assertThat(refresh.isHttpOnly()).isTrue();
        assertThat(refresh.getAttribute("SameSite")).isEqualTo("Strict");
        assertThat(first.getResponse().getContentAsString()).doesNotContain(refresh.getValue());
        mvc.perform(get("/api/v1/auth/me").cookie(refresh)).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + access))
                .andExpect(status().isOk()).andExpect(jsonPath("$.role").value("VIEWER"))
                .andExpect(jsonPath("$.emailVerified").value(false)).andExpect(jsonPath("$.profiles.length()").value(1));
        var rotated = mvc.perform(post("/api/v1/auth/refresh").cookie(refresh).with(realCsrf()))
                .andExpect(status().isOk()).andReturn();
        mvc.perform(post("/api/v1/auth/refresh").cookie(refresh).with(realCsrf())).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + body(rotated).get("accessToken")))
                .andExpect(status().isUnauthorized());
        var a = login();
        var b = login();
        mvc.perform(post("/api/v1/auth/logout-all").with(realCsrf()).header("Authorization", "Bearer " + body(a).get("accessToken")))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + body(b).get("accessToken"))).andExpect(status().isUnauthorized());
    }

    @Test
    void wrongAndAbsentCredentialsMatchAndAccountLimitCountsBoth() throws Exception {
        register();
        for (String email : new String[]{"viewer@example.com", "absent@example.com"}) {
            mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"email\":\"" + email + "\",\"password\":\"a-wrong-password\"}"))
                    .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("AUTHENTICATION_REQUIRED"));
        }
        for (int i = 0; i < 3; i++) login(); // registration and the wrong login already consumed two attempts.
        mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(credentials()))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void sharedEmailAndIpLimitsAreEnforced() throws Exception {
        for (int i = 0; i < 5; i++) mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON)
                .content(credentials())).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(credentials()))
                .andExpect(status().isTooManyRequests()).andExpect(jsonPath("$.code").value("RATE_LIMITED"));
        for (int i = 0; i < 60; i++) mvc.perform(post("/api/v1/auth/refresh").with(realCsrf())
                .with(r -> { r.setRemoteAddr("192.0.2.8"); return r; })).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/refresh").with(realCsrf()).with(r -> { r.setRemoteAddr("192.0.2.8"); return r; }))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void bearerLogoutAllStillRequiresCsrf() throws Exception {
        register();
        String access = (String) body(login()).get("accessToken");
        mvc.perform(post("/api/v1/auth/logout-all").header("Authorization", "Bearer " + access))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + access))
                .andExpect(status().isOk());
    }

    @Test
    void forgedExpiredWrongClaimsAndRevokedJwtAreRejected() throws Exception {
        register();
        var result = login();
        String access = (String) body(result).get("accessToken");
        String[] parts = access.split("\\.");
        String forged = parts[0] + "." + parts[1] + "." + (parts[2].startsWith("A") ? "B" : "A") + parts[2].substring(1);
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + forged)).andExpect(status().isUnauthorized());
        UUID id = jdbc.queryForObject("SELECT id FROM identity_accounts", UUID.class);
        UUID sid = jdbc.queryForObject("SELECT id FROM identity_sessions", UUID.class);
        for (String scenario : new String[]{"expired", "issuer", "audience", "role", "session", "future"}) {
            Instant issued = scenario.equals("expired") ? Instant.now().minusSeconds(1200) : Instant.now();
            if (scenario.equals("future")) issued = issued.plusSeconds(30);
            var claims = JwtClaimsSet.builder().issuer(scenario.equals("issuer") ? "wrong-issuer" : "movie-platform")
                    .audience(java.util.List.of(scenario.equals("audience") ? "wrong-audience" : "movie-platform"))
                    .subject(id.toString()).claim("sid", scenario.equals("session") ? UUID.randomUUID().toString() : sid.toString())
                    .claim("role", scenario.equals("role") ? "ADMIN" : "VIEWER")
                    .issuedAt(issued).expiresAt(issued.plusSeconds(600)).build();
            String token = encoders.getObject().encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
            mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + token)).andExpect(status().isUnauthorized());
        }
        mvc.perform(post("/api/v1/auth/logout").with(realCsrf()).cookie(result.getResponse().getCookie("movie-refresh")))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + access)).andExpect(status().isUnauthorized());
    }

    private String registration() { return "{\"email\":\"viewer@example.com\",\"password\":\"A-long-test-password-42\",\"name\":\"Viewer\"}"; }
    private RequestPostProcessor realCsrf() throws Exception {
        var result = mvc.perform(get("/api/v1/auth/csrf")).andExpect(status().isOk()).andReturn();
        Cookie cookie = result.getResponse().getCookie("movie-csrf");
        assertThat(cookie).isNotNull();
        String value = (String) body(result).get("token");
        return request -> {
            var cookies = new java.util.ArrayList<Cookie>();
            if (request.getCookies() != null) cookies.addAll(java.util.Arrays.asList(request.getCookies()));
            cookies.add(cookie);
            request.setCookies(cookies.toArray(Cookie[]::new));
            request.addHeader("X-CSRF-TOKEN", value);
            return request;
        };
    }
    private String credentials() { return "{\"email\":\"viewer@example.com\",\"password\":\"A-long-test-password-42\"}"; }
    private void register() throws Exception { mvc.perform(post("/api/v1/auth/register").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(registration())).andExpect(status().isAccepted()); }
    private MvcResult login() throws Exception { return mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(credentials())).andExpect(status().isOk()).andExpect(header().string("Cache-Control", "no-store")).andReturn(); }
    private Map<?, ?> body(MvcResult result) throws Exception { return json.readValue(result.getResponse().getContentAsString(), Map.class); }
}
