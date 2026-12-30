package com.movieplatform.catalog;
import java.util.UUID;
/** Metadata visible under current publication gates. */
public record PublishedMovie(UUID id, String title, Integer releaseYear, String contentType) {
    public PublishedMovie(UUID id, String title, Integer releaseYear) { this(id,title,releaseYear,"MOVIE"); }
}
