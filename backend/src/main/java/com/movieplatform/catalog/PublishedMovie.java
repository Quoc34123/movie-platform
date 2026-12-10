package com.movieplatform.catalog;

import java.util.UUID;

/** Public metadata, returned only for currently published movies. */
public record PublishedMovie(UUID id, String title, Integer releaseYear) { }
