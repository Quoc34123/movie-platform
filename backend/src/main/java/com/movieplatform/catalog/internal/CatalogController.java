package com.movieplatform.catalog.internal;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.util.UUID;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class CatalogController {
    private final CatalogStore store;
    private final CatalogTmdbSync tmdbSync;
    private final CatalogPublicCache cache;
    CatalogController(CatalogStore store, CatalogTmdbSync tmdbSync, CatalogPublicCache cache) {
        this.store = store; this.tmdbSync = tmdbSync; this.cache = cache;
    }

    @GetMapping("/api/v1/movies")
    ResponseEntity<MoviePage> published(@RequestParam(defaultValue = "20") int limit, @RequestParam(required = false) UUID before,
                                        @RequestParam(required = false) UUID genre, @RequestParam(required = false) String contentType) {
        return ResponseEntity.ok().header("Cache-Control", "public, max-age=60").body(
                cache.read("movies:" + limit + ":" + before + ":" + genre + ":" + contentType, MoviePage.class, () -> store.movies(true, limit, before, genre, contentType)));
    }

    @GetMapping("/api/v1/search")
    ResponseEntity<MoviePage> search(@RequestParam String q, @RequestParam(defaultValue = "20") int limit,
                                    @RequestParam(required = false) UUID before, @RequestParam(required = false) String contentType) {
        return ResponseEntity.ok().header("Cache-Control", "public, max-age=60").body(
                cache.read("search:" + limit + ":" + before + ":" + q + ":" + contentType, MoviePage.class, () -> store.search(q, limit, before,contentType)));
    }

    @GetMapping("/api/v1/genres")
    ResponseEntity<GenrePage> publicGenres(@RequestParam(defaultValue = "20") int limit, @RequestParam(required = false) UUID after) {
        return ResponseEntity.ok().header("Cache-Control", "public, max-age=60").body(
                cache.read("genres:" + limit + ":" + after, GenrePage.class, () -> store.genres(limit, after)));
    }

    @GetMapping("/api/v1/movies/{id}")
    ResponseEntity<CatalogMovie> publishedMovie(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control", "public, max-age=60").body(
                cache.read("movie:" + id, CatalogMovie.class, () -> store.movie(id, true)));
    }

    @GetMapping("/api/v1/admin/genres")
    ResponseEntity<GenrePage> genres(@RequestParam(defaultValue = "20") int limit, @RequestParam(required = false) UUID after) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(store.genres(limit, after));
    }

    @GetMapping("/api/v1/admin/genres/{id}/usage")
    ResponseEntity<AdminGenreUsage> genreUsage(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(store.genreUsage(id));
    }

    @PostMapping("/api/v1/admin/genres")
    ResponseEntity<CatalogGenre> createGenre(@RequestBody GenreInput input) {
        CatalogGenre genre = store.createGenre(input);
        return ResponseEntity.created(URI.create("/api/v1/admin/genres/" + genre.id()))
                .header("Cache-Control", "no-store").body(genre);
    }

    @PutMapping("/api/v1/admin/genres/{id}")
    ResponseEntity<CatalogGenre> renameGenre(@PathVariable UUID id, @RequestBody GenreInput input) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(store.renameGenre(id, input));
    }

    @DeleteMapping("/api/v1/admin/genres/{id}")
    ResponseEntity<Void> deleteGenre(@PathVariable UUID id) {
        store.deleteGenre(id);
        return ResponseEntity.noContent().header("Cache-Control", "no-store").build();
    }

    @GetMapping("/api/v1/admin/movies")
    ResponseEntity<MoviePage> movies(@RequestParam(defaultValue = "20") int limit, @RequestParam(required = false) UUID before, @RequestParam(required = false) String contentType) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(store.movies(false, limit, before,null,contentType));
    }

    @GetMapping("/api/v1/admin/movies/{id}")
    ResponseEntity<CatalogMovie> movie(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(store.movie(id, false));
    }

    @PostMapping("/api/v1/admin/movies")
    ResponseEntity<CatalogMovie> createMovie(@RequestBody MovieInput input) {
        CatalogMovie movie = store.createMovie(input);
        return ResponseEntity.created(URI.create("/api/v1/admin/movies/" + movie.id()))
                .header("Cache-Control", "no-store").body(movie);
    }

    @PutMapping("/api/v1/admin/movies/{id}")
    ResponseEntity<CatalogMovie> replaceMovie(@PathVariable UUID id, @RequestBody MovieInput input) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(store.replaceMovie(id, input));
    }

    @DeleteMapping("/api/v1/admin/movies/{id}")
    ResponseEntity<Void> deleteMovie(@PathVariable UUID id) {
        store.deleteMovie(id);
        return ResponseEntity.noContent().header("Cache-Control", "no-store").build();
    }

    @PostMapping("/api/v1/admin/movies/{id}/tmdb-sync")
    ResponseEntity<TmdbSyncQueued> syncMovie(@PathVariable UUID id, @RequestBody TmdbSyncInput input) {
        return ResponseEntity.accepted().header("Cache-Control", "no-store").body(tmdbSync.enqueue(id, input));
    }
}
