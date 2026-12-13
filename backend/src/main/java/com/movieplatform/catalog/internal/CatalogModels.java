package com.movieplatform.catalog.internal;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

record CatalogGenre(UUID id, String name) { }
record AdminGenreUsage(UUID id, String name, long associatedContentCount) { }
record GenrePage(List<CatalogGenre> items, UUID nextCursor) { }
record GenreInput(String name) { }
record MovieInput(String title, String synopsis, Integer releaseYear, Boolean published, List<UUID> genreIds) { }
record CatalogMovie(UUID id, String title, String synopsis, Integer releaseYear, boolean published,
                    List<CatalogGenre> genres, Instant createdAt) { }
record MoviePage(List<CatalogMovie> items, UUID nextCursor) { }
record MovieRow(UUID id, String title, String synopsis, Integer releaseYear, boolean published, Instant createdAt) { }
