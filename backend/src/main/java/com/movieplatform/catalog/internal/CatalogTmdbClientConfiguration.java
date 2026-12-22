package com.movieplatform.catalog.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.time.Duration;

@Configuration(proxyBeanMethods = false)
class CatalogTmdbClientConfiguration {
    @Bean
    CatalogTmdbClient catalogTmdbClient(
            @Value("${movie.catalog.tmdb-base-url:https://api.themoviedb.org/3}") String baseUrl,
            @Value("${movie.catalog.tmdb-token:}") String token,
            @Value("${movie.catalog.tmdb-connect-timeout:2s}") Duration connectTimeout,
            @Value("${movie.catalog.tmdb-response-timeout:5s}") Duration responseTimeout) {
        return new CatalogTmdbClient(baseUrl, token, connectTimeout, responseTimeout);
    }
}
