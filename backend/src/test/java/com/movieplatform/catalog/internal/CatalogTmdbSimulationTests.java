package com.movieplatform.catalog.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import static org.assertj.core.api.Assertions.*;

/** Optional real adapter -> locally authored Postman simulation, never live TMDB. */
@EnabledIfEnvironmentVariable(named="MOVIE_TMDB_SIMULATION_URL",matches="http://(?:127\\.0\\.0\\.1|localhost):[0-9]+/tmdb/3")
class CatalogTmdbSimulationTests {
    private CatalogTmdbClient client() {
        return new CatalogTmdbClient(System.getenv("MOVIE_TMDB_SIMULATION_URL"),"fixture-token");
    }
    @Test void retrievesAndSearchesSintelThroughTheSimulation() throws Exception {
        var movie = client().fetch(45745);
        assertThat(movie.title()).isEqualTo("Sintel");
        assertThat(movie.runtimeMinutes()).isEqualTo(14);
        assertThat(client().search("Sintel",1).items()).extracting(TmdbDetails::tmdbId).containsExactly(45745);
        assertThat(client().search("no matching title",1).items()).isEmpty();
    }
    @Test void classifiesSimulatedRateLimitAndOutageWithoutInlineRetries() {
        assertThatThrownBy(() -> client().search("rate-limit",1)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> { assertThat(failure.providerStatus()).isEqualTo(429); assertThat(failure.retryAfter().toSeconds()).isEqualTo(3); });
        assertThatThrownBy(() -> client().search("unavailable",1)).isInstanceOfSatisfying(CatalogTmdbFailure.class,
                failure -> { assertThat(failure.providerStatus()).isEqualTo(503); assertThat(failure.transientFailure()).isTrue(); });
    }
}
