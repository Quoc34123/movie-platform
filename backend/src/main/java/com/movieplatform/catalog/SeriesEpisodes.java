package com.movieplatform.catalog;
import java.util.List;
import java.util.UUID;
/** Bounded published episodes in season and episode order. Throws CatalogContentNotFound for unavailable parents. */
public interface SeriesEpisodes { List<PublishedEpisode> episodes(UUID seriesId); }
