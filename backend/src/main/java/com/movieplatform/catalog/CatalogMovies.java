package com.movieplatform.catalog;

import java.util.UUID;

/** Catalog-owned existence check for administrative cross-module use cases. Includes drafts. */
public interface CatalogMovies {
    boolean exists(UUID movieId);
    /** Hold a catalog identity until the caller transaction completes; absent identities throw CatalogContentNotFound. */
    default void lockForMedia(UUID movieId) { }
    default boolean isSeries(UUID movieId) { return false; }
}
