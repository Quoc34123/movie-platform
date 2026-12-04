package com.movieplatform.identity.internal;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import java.time.Instant;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;

class AuthConfigurationTests {
    @Test
    void absentOrShortSigningKeyCannotStartTokenIssuer() {
        for (String key : new String[]{"", "short"}) assertThatThrownBy(() -> new AuthTokens(key, null))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("MOVIE_JWT_SECRET");
    }

    @Test
    void secureCookieNamesPreventDomainAndPathOverrides() {
        var cookies = new AuthCookies(true);
        var response = new MockHttpServletResponse();
        var request = new MockHttpServletRequest();
        cookies.set(response, new SessionGrant(UUID.randomUUID(), UUID.randomUUID(), "VIEWER", "test-fixture", Instant.now().plusSeconds(600)));
        String refresh = response.getHeader("Set-Cookie");
        assertThat(refresh).startsWith("__Host-movie-refresh=").contains("Secure", "HttpOnly", "SameSite=Strict", "Path=/").doesNotContain("Domain=");
        cookies.csrf().saveToken(cookies.csrf().generateToken(request), request, response);
        var csrfCookie = response.getCookie("__Host-movie-csrf");
        assertThat(csrfCookie).isNotNull();
        assertThat(csrfCookie.getSecure()).isTrue();
        assertThat(csrfCookie.isHttpOnly()).isTrue();
        assertThat(csrfCookie.getAttribute("SameSite")).isEqualTo("Strict");
        assertThat(csrfCookie.getPath()).isEqualTo("/");
        assertThat(csrfCookie.getDomain()).isNull();
    }
}
