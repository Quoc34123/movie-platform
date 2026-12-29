package com.movieplatform.catalog.internal;

import java.util.List;
import java.util.UUID;

record TmdbSeasonSummary(int tmdbId, int number, String title, int episodeCount) { }
record TmdbSeriesPreview(TmdbDetails series, List<TmdbSeasonSummary> seasons, boolean specialsExcluded,
                         boolean importable, UUID importedSeriesId) { }
record TmdbImportedEpisode(int tmdbId, int number, TmdbDetails metadata) { }
record TmdbImportedSeason(int number, String title, List<TmdbImportedEpisode> episodes) { }
record TmdbSeriesBundle(TmdbDetails series, List<TmdbImportedSeason> seasons) { }
record TmdbSeriesImportStatus(UUID jobId, int tmdbId, String status, UUID seriesId, int seasonCount, int episodeCount) { }
