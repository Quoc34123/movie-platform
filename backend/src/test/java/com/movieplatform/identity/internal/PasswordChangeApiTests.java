package com.movieplatform.identity.internal;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class PasswordChangeApiTests extends AuthApiTests {
    @Test
    void requiresCurrentPasswordAndRevokesAllSessionsAndEmailLinks() throws Exception {
        mvc.perform(post("/api/v1/auth/register").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(registration())).andExpect(status().isAccepted());
        var first = mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(credentials())).andExpect(status().isOk()).andReturn();
        var second = mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(credentials())).andExpect(status().isOk()).andReturn();
        String access = (String) body(first).get("accessToken");
        String next = "Replacement-password-42";
        String payload = "{\"currentPassword\":\"A-long-test-password-42\",\"newPassword\":\"" + next + "\"}";
        mvc.perform(post("/api/v1/auth/password/change").header("Authorization", "Bearer " + access).contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isForbidden());
        mvc.perform(post("/api/v1/auth/password/change").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(payload)).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/password/change").with(realCsrf()).header("Authorization", "Bearer " + access).contentType(MediaType.APPLICATION_JSON).content(payload.replace("A-long-test-password-42", "Wrong-current-password"))).andExpect(status().isBadRequest());
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + access)).andExpect(status().isOk());
        var changed = mvc.perform(post("/api/v1/auth/password/change").with(realCsrf()).header("Authorization", "Bearer " + access).contentType(MediaType.APPLICATION_JSON).content(payload))
                .andExpect(status().isNoContent()).andExpect(header().string("Cache-Control", "no-store")).andReturn();
        assertThat(changed.getResponse().getCookie("movie-refresh").getMaxAge()).isZero();
        assertThat(changed.getResponse().getCookie("movie-csrf").getMaxAge()).isZero();
        for (var result : new org.springframework.test.web.servlet.MvcResult[]{first, second}) {
            mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + body(result).get("accessToken"))).andExpect(status().isUnauthorized());
            mvc.perform(post("/api/v1/auth/refresh").with(realCsrf()).cookie(result.getResponse().getCookie("movie-refresh"))).andExpect(status().isUnauthorized());
        }
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_email_tokens WHERE used_at IS NULL", Integer.class)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM identity_email_deliveries WHERE encrypted_token IS NOT NULL", Integer.class)).isZero();
        mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(credentials())).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(credentials().replace("A-long-test-password-42", next))).andExpect(status().isOk());
    }

    @Test
    void rejectsInvalidAndIdenticalNewPasswordsWithoutRevokingSession() throws Exception {
        mvc.perform(post("/api/v1/auth/register").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(registration())).andExpect(status().isAccepted());
        var result = mvc.perform(post("/api/v1/auth/login").with(realCsrf()).contentType(MediaType.APPLICATION_JSON).content(credentials())).andExpect(status().isOk()).andReturn();
        String access = (String) body(result).get("accessToken");
        for (String next : new String[]{"short", "A-long-test-password-42", "界".repeat(25)}) {
            mvc.perform(post("/api/v1/auth/password/change").with(realCsrf()).header("Authorization", "Bearer " + access).contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsString(java.util.Map.of("currentPassword", "A-long-test-password-42", "newPassword", next))))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(get("/api/v1/auth/me").header("Authorization", "Bearer " + access)).andExpect(status().isOk());
    }
}
