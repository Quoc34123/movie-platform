package com.movieplatform.identity.internal;

import com.movieplatform.shared.ApiErrorWriter;
import com.movieplatform.shared.HttpSecurityPolicy;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.config.ObjectPostProcessor;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.csrf.XorCsrfTokenRequestAttributeHandler;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.authentication.session.NullAuthenticatedSessionStrategy;
import org.springframework.security.web.savedrequest.NullRequestCache;
import org.springframework.web.filter.OncePerRequestFilter;
import java.io.IOException;
import java.util.Set;

@Configuration(proxyBeanMethods = false)
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class AuthSecurityConfiguration {
    @Bean JwtEncoder authJwtEncoder(AuthTokens tokens) { return tokens.encoder(); }
    @Bean JwtDecoder authJwtDecoder(AuthTokens tokens) { return tokens.decoder(); }

    @Bean
    HttpSecurityPolicy identitySecurity(AuthTokens tokens, AuthCookies cookies, AuthRateLimiter limits, ApiErrorWriter errors) {
        return http -> {
            var authorities = new JwtGrantedAuthoritiesConverter();
            authorities.setAuthoritiesClaimName("role");
            authorities.setAuthorityPrefix("ROLE_");
            var converter = new JwtAuthenticationConverter();
            converter.setJwtGrantedAuthoritiesConverter(authorities);
            http.sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                    .requestCache(cache -> cache.requestCache(new NullRequestCache()))
                    .logout(logout -> logout.disable())
                    .csrf(csrf -> csrf.csrfTokenRepository(cookies.csrf())
                            .csrfTokenRequestHandler(new XorCsrfTokenRequestAttributeHandler())
                            // Stateless bearer requests must not invalidate another request's CSRF.
                            // Controller login/logout already clear it explicitly.
                            .sessionAuthenticationStrategy(new NullAuthenticatedSessionStrategy())
                            .withObjectPostProcessor(new ObjectPostProcessor<CsrfFilter>() {
                                @Override public <O extends CsrfFilter> O postProcess(O filter) {
                                    // Resource-server defaults exempt bearer requests. Our auth contract requires
                                    // the cookie/header handshake for every unsafe request, including logout-all.
                                    filter.setRequireCsrfProtectionMatcher(CsrfFilter.DEFAULT_CSRF_MATCHER);
                                    return filter;
                                }
                            }))
                    .authorizeHttpRequests(auth -> auth.requestMatchers(HttpMethod.GET, "/api/v1/auth/csrf").permitAll()
                            .requestMatchers(HttpMethod.POST, "/api/v1/auth/register", "/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/logout",
                                    "/api/v1/auth/verification/resend", "/api/v1/auth/verification/confirm", "/api/v1/auth/password/forgot", "/api/v1/auth/password/reset").permitAll())
                    .oauth2ResourceServer(resource -> resource.jwt(jwt -> jwt.decoder(tokens.decoder()).jwtAuthenticationConverter(converter))
                            .authenticationEntryPoint((request, response, exception) -> errors.write(request, response, 401))
                            .accessDeniedHandler((request, response, exception) -> errors.write(request, response, 403)))
                    .addFilterBefore(new AuthFilter(limits, errors), BearerTokenAuthenticationFilter.class);
        };
    }

    private static class AuthFilter extends OncePerRequestFilter {
        private final AuthRateLimiter limits;
        private final ApiErrorWriter errors;
        private static final Set<String> LIMITED = Set.of("/api/v1/auth/login", "/api/v1/auth/register", "/api/v1/auth/refresh",
                "/api/v1/auth/verification/resend", "/api/v1/auth/verification/confirm", "/api/v1/auth/password/forgot", "/api/v1/auth/password/reset");
        AuthFilter(AuthRateLimiter limits, ApiErrorWriter errors) { this.limits = limits; this.errors = errors; }
        @Override
        protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws IOException, ServletException {
            if (request.getRequestURI().startsWith("/api/v1/auth/")
                    || request.getRequestURI().equals("/api/v1/profiles")
                    || request.getRequestURI().startsWith("/api/v1/profiles/")
                    || request.getRequestURI().startsWith("/api/v1/playback/")) response.setHeader("Cache-Control", "no-store");
            try {
                if (request.getMethod().equals("POST") && LIMITED.contains(request.getRequestURI())) limits.ip(request.getRemoteAddr());
                chain.doFilter(request, response);
            } catch (AuthFailure failure) { errors.write(request, response, failure.status()); }
        }
    }
}
