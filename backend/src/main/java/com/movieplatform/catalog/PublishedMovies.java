package com.movieplatform.catalog;

import java.util.List;
import java.util.UUID;

/** Bounded published-only lookup for user-facing module projections. */
public interface PublishedMovies {
    List<PublishedMovie> findPublished(List<UUID> movieIds);
}
