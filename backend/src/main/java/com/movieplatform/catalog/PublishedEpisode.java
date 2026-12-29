package com.movieplatform.catalog;
import java.util.UUID;
public record PublishedEpisode(UUID id, UUID seriesId, String seriesTitle, int seasonNumber, int number, String title) { }
