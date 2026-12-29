package com.movieplatform.catalog.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;

import static org.assertj.core.api.Assertions.assertThat;

/** Opt-in provider smoke test; the read token stays in the test process environment. */
@EnabledIfEnvironmentVariable(named = "TMDB_LIVE_TEST", matches = "true")
class CatalogTmdbLiveProviderTests {
    @Test void parsesACompleteTvHierarchyFromTheConfiguredProviderWithoutCatalogWrites() throws Exception {
        String token=System.getenv("TMDB_ACCESS_TOKEN");
        assertThat(token).isNotBlank();
        var transport=new CatalogTmdbClient("https://api.themoviedb.org/3",token,
                java.time.Duration.ofSeconds(30),java.time.Duration.ofSeconds(45));
        var client=new CatalogTmdbSeriesClient(transport);
        var preview=client.preview(1396);
        assertThat(preview.importable()).isTrue();
        var bundle=client.load(1396);
        assertThat(bundle.series().tmdbId()).isEqualTo(1396);
        assertThat(bundle.seasons()).hasSize(preview.seasons().size());
        assertThat(bundle.seasons().stream().mapToInt(season->season.episodes().size()).sum())
                .isEqualTo(preview.seasons().stream().mapToInt(TmdbSeasonSummary::episodeCount).sum()).isPositive();
        assertThat(bundle.seasons()).allSatisfy(season->{
            assertThat(season.number()).isPositive();
            assertThat(season.episodes()).allSatisfy(episode->{
                assertThat(episode.number()).isPositive(); assertThat(episode.metadata().title()).isNotBlank();
            });
        });
    }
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
