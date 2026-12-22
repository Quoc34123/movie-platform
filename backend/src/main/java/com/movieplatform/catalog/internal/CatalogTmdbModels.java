package com.movieplatform.catalog.internal;

import java.time.LocalDate;
import java.util.List;

record TmdbGenre(int tmdbId, String name) { }
record TmdbDetails(String title, String synopsis, Integer releaseYear, Integer tmdbId,
                   LocalDate releaseDate, Integer runtimeMinutes, List<TmdbGenre> genres,
                   String poster, String backdrop, Double voteAverage) {
    TmdbDetails(String title, String synopsis, Integer releaseYear) {
        this(title, synopsis, releaseYear, null, null, null, List.of(), null, null, null);
    }
}
record TmdbSearchResult(List<TmdbDetails> items, int page, int totalPages) { }
