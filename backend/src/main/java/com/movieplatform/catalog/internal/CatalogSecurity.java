package com.movieplatform.catalog.internal;

import com.movieplatform.shared.HttpSecurityPolicy;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;

@Configuration(proxyBeanMethods = false)
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class CatalogSecurity {
    @Bean HttpSecurityPolicy catalogPolicy() {
        return http -> http.authorizeHttpRequests(auth -> auth
                .requestMatchers(HttpMethod.GET, "/api/v1/movies", "/api/v1/movies/*", "/api/v1/movies/*/seasons", "/api/v1/movies/*/episode-context", "/api/v1/lists", "/api/v1/lists/*", "/api/v1/search", "/api/v1/genres").permitAll()
                .requestMatchers("/api/v1/admin/**").hasRole("ADMIN"));
    }
}
