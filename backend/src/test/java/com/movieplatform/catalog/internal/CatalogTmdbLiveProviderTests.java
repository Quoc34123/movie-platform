package com.movieplatform.catalog.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import static org.assertj.core.api.Assertions.assertThat;

/** Opt-in provider smoke test; the read token stays in the test process environment. */
@EnabledIfEnvironmentVariable(named = "TMDB_LIVE_TEST", matches = "true")
class CatalogTmdbLiveProviderTests {
    @Test void parsesSintelSearchAndDetailsFromTheConfiguredProvider() throws Exception {
        String token = System.getenv("TMDB_ACCESS_TOKEN");
        assertThat(token).isNotBlank();

        var client = new CatalogTmdbClient("https://api.themoviedb.org/3", token,
                java.time.Duration.ofSeconds(30), java.time.Duration.ofSeconds(45));
        var results = client.search("Sintel", 1);
        assertThat(results.items()).extracting(TmdbDetails::tmdbId).contains(45745);

        var movie = client.fetch(45745);
        assertThat(movie.title()).isEqualTo("Sintel");
        assertThat(movie.runtimeMinutes()).isEqualTo(14);
    }
}
