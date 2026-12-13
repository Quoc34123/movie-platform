package com.movieplatform.identity.internal;

import com.movieplatform.identity.IdentityProfiles;
import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/auth")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class AuthController {
    private final IdentityAccounts accounts;
    private final AuthSessions sessions;
    private final AuthTokens tokens;
    private final AuthCookies cookies;
    private final AuthRateLimiter limits;
    private final ApiErrorWriter errors;
    private final JdbcTemplate jdbc;
    private final IdentityProfiles profiles;
    private final IdentityDeletion deletion;
    private final IdentityPasswordChange passwordChange;

    AuthController(IdentityAccounts accounts, AuthSessions sessions, AuthTokens tokens, AuthCookies cookies,
                   AuthRateLimiter limits, ApiErrorWriter errors, JdbcTemplate jdbc, IdentityProfiles profiles, IdentityDeletion deletion, IdentityPasswordChange passwordChange) {
        this.accounts = accounts; this.sessions = sessions; this.tokens = tokens; this.cookies = cookies;
        this.limits = limits; this.errors = errors; this.jdbc = jdbc; this.profiles = profiles;
        this.deletion = deletion;
        this.passwordChange = passwordChange;
    }

    @GetMapping("/csrf")
    Map<String, String> csrf(CsrfToken token) { return Map.of("token", token.getToken(), "headerName", token.getHeaderName()); }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String, String> register(@Valid @RequestBody Registration input) {
        limits.account(input.email());
        try { accounts.createViewer(input.email(), input.password(), input.name()); }
        catch (IdentityRuleViolation failure) {
            if (failure.reason() != IdentityRuleViolation.Reason.DUPLICATE_EMAIL) throw failure;
        }
        return Map.of("message", "The registration request has been processed.");
    }

    @PostMapping("/login")
    AuthTokens.AccessGrant login(@Valid @RequestBody Credentials input, HttpServletRequest request, HttpServletResponse response) {
        limits.account(input.email());
        var grant = sessions.login(input.email(), input.password());
        var access = tokens.issue(grant);
        cookies.set(response, grant);
        cookies.clearCsrf(request, response);
        return access;
    }

    @PostMapping("/refresh")
    AuthTokens.AccessGrant refresh(HttpServletRequest request, HttpServletResponse response) {
        var grant = sessions.refresh(cookies.read(request));
        var access = tokens.issue(grant);
        cookies.set(response, grant);
        return access;
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(HttpServletRequest request, HttpServletResponse response) {
        sessions.logout(cookies.read(request));
        cookies.clear(request, response);
    }

    @PostMapping("/logout-all")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logoutAll(@AuthenticationPrincipal Jwt jwt, HttpServletRequest request, HttpServletResponse response) {
        sessions.logoutAll(UUID.fromString(jwt.getSubject()));
        cookies.clear(request, response);
    }

    @GetMapping("/me")
    Map<String, Object> me(@AuthenticationPrincipal Jwt jwt) {
        UUID id = UUID.fromString(jwt.getSubject());
        var account = jdbc.queryForMap("SELECT email, role, email_verified FROM identity_accounts WHERE id = ?", id);
        return Map.of("id", id, "email", account.get("email"), "role", account.get("role"),
                "emailVerified", account.get("email_verified"), "profiles", profiles.list(id));
    }

    @PostMapping("/password/change")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changePassword(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody PasswordChange input,
                        HttpServletRequest request, HttpServletResponse response) {
        limits.ip(request.getRemoteAddr());
        limits.account(jwt.getSubject());
        passwordChange.change(UUID.fromString(jwt.getSubject()), UUID.fromString(jwt.getClaimAsString("sid")), input.currentPassword(), input.newPassword());
        cookies.clear(request, response);
    }

    @DeleteMapping("/account")
    @ResponseStatus(HttpStatus.ACCEPTED)
    Map<String, String> deleteAccount(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Deletion input,
                                     HttpServletRequest request, HttpServletResponse response) {
        limits.ip(request.getRemoteAddr());
        limits.account(jwt.getSubject());
        deletion.request(UUID.fromString(jwt.getSubject()), UUID.fromString(jwt.getClaimAsString("sid")), input.password(), input.confirmation());
        cookies.clear(request, response);
        return Map.of("message", "Account deleted and all sessions revoked. Sandbox provider cleanup is pending.", "providerCleanup", "pending");
    }

    @ExceptionHandler(AuthFailure.class)
    void failure(AuthFailure failure, HttpServletRequest request, HttpServletResponse response) throws IOException {
        if (request.getRequestURI().equals("/api/v1/auth/refresh")) cookies.clear(request, response);
        errors.write(request, response, failure.status());
    }

    @ExceptionHandler(IdentityRuleViolation.class)
    void invalid(IdentityRuleViolation failure, HttpServletRequest request, HttpServletResponse response) throws IOException {
        errors.write(request, response, 400);
    }

    record Credentials(@Size(max = 300) String email, @Size(max = 72) String password) {
        @Override public String toString() { return "Credentials[redacted]"; }
    }
    record PasswordChange(@Size(min = 1, max = 72) String currentPassword, @Size(min = 12, max = 72) String newPassword) {
        @Override public String toString() { return "PasswordChange[redacted]"; }
    }
    record Registration(@Size(max = 300) String email, @Size(max = 72) String password, @Size(max = 200) String name) {
        @Override public String toString() { return "Registration[redacted]"; }
    }
    record Deletion(@Size(min = 1, max = 72) String password, @Size(max = 6) String confirmation) {
        @Override public String toString() { return "Deletion[redacted]"; }
    }
}
