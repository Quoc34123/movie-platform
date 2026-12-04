package com.movieplatform.identity.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.security.oauth2.core.*;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.*;
import org.springframework.stereotype.Component;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Component
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class AuthTokens {
    private final JwtEncoder encoder;
    private final NimbusJwtDecoder decoder;
    AuthTokens(@Value("${movie.identity.jwt-secret:}") String secret, AuthSessions sessions) {
        byte[] bytes = secret.getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) throw new IllegalStateException("Set MOVIE_JWT_SECRET to at least 32 UTF-8 bytes");
        var key = new SecretKeySpec(bytes, "HmacSHA256");
        encoder = NimbusJwtEncoder.withSecretKey(key).build();
        decoder = NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
        decoder.setJwtValidator(new DelegatingOAuth2TokenValidator<>(new JwtTimestampValidator(Duration.ZERO),
                new JwtIssuerValidator("movie-platform"), jwt -> validate(jwt, sessions)));
    }

    JwtEncoder encoder() { return encoder; }
    JwtDecoder decoder() { return decoder; }
    AccessGrant issue(SessionGrant grant) {
        Instant issued = Instant.now();
        Instant expiry = issued.plusSeconds(600).isBefore(grant.expiresAt()) ? issued.plusSeconds(600) : grant.expiresAt();
        var claims = JwtClaimsSet.builder().issuer("movie-platform").audience(List.of("movie-platform"))
                .subject(grant.accountId().toString()).claim("sid", grant.sessionId().toString()).claim("role", grant.role())
                .issuedAt(issued).expiresAt(expiry).build();
        String access = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims)).getTokenValue();
        return new AccessGrant(access, "Bearer", Math.max(1, Duration.between(issued, expiry).getSeconds()));
    }

    private OAuth2TokenValidatorResult validate(Jwt jwt, AuthSessions sessions) {
        try {
            Instant issued = jwt.getIssuedAt();
            Instant expiry = jwt.getExpiresAt();
            if (issued != null && expiry != null && !issued.isAfter(Instant.now()) && expiry.isAfter(issued)
                    && !expiry.isAfter(issued.plusSeconds(600)) && jwt.getAudience().contains("movie-platform")
                    && sessions.isActive(UUID.fromString(jwt.getSubject()), UUID.fromString(jwt.getClaimAsString("sid")), jwt.getClaimAsString("role")))
                return OAuth2TokenValidatorResult.success();
        } catch (RuntimeException invalidOrUnavailable) { /* Invalid claims or unavailable database fail closed. */ }
        return OAuth2TokenValidatorResult.failure(new OAuth2Error("invalid_token", "The token is invalid.", null));
    }
    record AccessGrant(String accessToken, String tokenType, long expiresIn) {
        @Override public String toString() { return "AccessGrant[redacted]"; }
    }
}
