package com.movieplatform.catalog;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import com.fasterxml.jackson.annotation.JsonInclude;

/** Public catalog card; deliberately contains no viewer information. */
public record RankingMovie(UUID id,String title,String synopsis,Integer releaseYear,boolean published,
        List<Genre> genres,Instant createdAt,Integer tmdbId,LocalDate releaseDate,Integer runtimeMinutes,
        String poster,String backdrop,@JsonInclude(JsonInclude.Include.NON_NULL) Rating rating,String contentType) {
    public record Genre(UUID id,String name) { }
    public record Rating(double value,String source) { }
}
