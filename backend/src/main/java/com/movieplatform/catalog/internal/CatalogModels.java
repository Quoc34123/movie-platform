package com.movieplatform.catalog.internal;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

record CatalogGenre(UUID id, String name) { }
record AdminGenreUsage(UUID id, String name, long associatedContentCount) { }
record GenrePage(List<CatalogGenre> items, UUID nextCursor) { }
record GenreInput(String name) { }
record MovieInput(String title, String synopsis, Integer releaseYear, Boolean published, List<UUID> genreIds, String contentType) {
    MovieInput(String title, String synopsis, Integer releaseYear, Boolean published, List<UUID> genreIds) {
        this(title,synopsis,releaseYear,published,genreIds,null);
    }
}
record CatalogMovie(UUID id, String title, String synopsis, Integer releaseYear, boolean published,
                    List<CatalogGenre> genres, Instant createdAt, Integer tmdbId, LocalDate releaseDate,
                    Integer runtimeMinutes, String poster, String backdrop,
                    @JsonInclude(JsonInclude.Include.NON_NULL) CatalogRating rating, String contentType) {
    CatalogMovie(UUID id, String title, String synopsis, Integer releaseYear, boolean published, List<CatalogGenre> genres, Instant createdAt, Integer tmdbId, LocalDate releaseDate, Integer runtimeMinutes, String poster, String backdrop, CatalogRating rating) {
        this(id,title,synopsis,releaseYear,published,genres,createdAt,tmdbId,releaseDate,runtimeMinutes,poster,backdrop,rating,"MOVIE");
    }
    CatalogMovie(UUID id, String title, String synopsis, Integer releaseYear, boolean published,
                 List<CatalogGenre> genres, Instant createdAt) {
        this(id,title,synopsis,releaseYear,published,genres,createdAt,null,null,null,null,null,null);
    }
}
record CatalogRating(double value, String source) { }
record MoviePage(List<CatalogMovie> items, UUID nextCursor) { }
record MovieRow(UUID id, String title, String synopsis, Integer releaseYear, boolean published, Instant createdAt,
                Integer tmdbId, LocalDate releaseDate, Integer runtimeMinutes, String poster,
                String backdrop, Double voteAverage, String contentType) { }
