package com.movieplatform.catalog;

import java.util.UUID;

/** Catalog-owned existence check for administrative cross-module use cases. Includes drafts. */
public interface CatalogMovies {
    boolean exists(UUID movieId);
}
