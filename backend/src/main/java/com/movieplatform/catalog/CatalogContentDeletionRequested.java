package com.movieplatform.catalog;
import java.util.UUID;
/** Synchronous veto point inside the catalog deletion transaction. */
public record CatalogContentDeletionRequested(UUID movieId) { }
