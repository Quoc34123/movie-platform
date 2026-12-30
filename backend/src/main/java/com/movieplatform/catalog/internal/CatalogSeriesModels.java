package com.movieplatform.catalog.internal;
import java.util.List;
import java.util.UUID;
record SeasonInput(Integer number, String title) { }
record EpisodeInput(Integer number, String title, String synopsis, Integer releaseYear, Boolean published, String poster) { }
record CatalogEpisode(UUID id, UUID seriesId, UUID seasonId, int seasonNumber, int number, String title,
                      String synopsis, Integer releaseYear, boolean published, String poster) { }
record CatalogSeason(UUID id, UUID seriesId, int number, String title, List<CatalogEpisode> episodes) { }
record SeriesHierarchy(UUID seriesId, List<CatalogSeason> seasons) { }
record EpisodeSeries(UUID id, String title, String poster, String backdrop) { }
record EpisodeContext(CatalogEpisode episode, EpisodeSeries series, CatalogEpisode previous, CatalogEpisode next) { }
