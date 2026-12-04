package com.movieplatform.identity.internal;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.stereotype.Component;
import java.time.Duration;
import java.time.Instant;

@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class AuthCookies {
    private final boolean secure;
    private final String refreshName;
    private final CookieCsrfTokenRepository csrf = new CookieCsrfTokenRepository();

    AuthCookies(@Value("${movie.identity.cookie-secure:true}") boolean secure) {
        this.secure = secure;
        this.refreshName = secure ? "__Host-movie-refresh" : "movie-refresh";
        csrf.setCookieName(secure ? "__Host-movie-csrf" : "movie-csrf");
        csrf.setHeaderName("X-CSRF-TOKEN");
        csrf.setCookieCustomizer(cookie -> cookie.httpOnly(true).secure(secure).sameSite("Strict").path("/"));
    }

    CookieCsrfTokenRepository csrf() { return csrf; }
    String read(HttpServletRequest request) {
        if (request.getCookies() != null) for (var cookie : request.getCookies())
            if (cookie.getName().equals(refreshName)) return cookie.getValue();
        return null;
    }
    void set(HttpServletResponse response, SessionGrant grant) {
        write(response, grant.refreshToken(), Math.max(0, Duration.between(Instant.now(), grant.expiresAt()).getSeconds()));
    }
    void clear(HttpServletRequest request, HttpServletResponse response) { write(response, "", 0); clearCsrf(request, response); }
    void clearCsrf(HttpServletRequest request, HttpServletResponse response) { csrf.saveToken(null, request, response); }
    private void write(HttpServletResponse response, String value, long seconds) {
        response.addHeader(HttpHeaders.SET_COOKIE, ResponseCookie.from(refreshName, value).httpOnly(true)
                .secure(secure).sameSite("Strict").path("/").maxAge(seconds).build().toString());
    }
}
