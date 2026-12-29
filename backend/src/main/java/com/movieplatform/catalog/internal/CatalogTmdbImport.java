package com.movieplatform.catalog.internal;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.UUID;

/** Catalog-owned persistence; no upstream call, media mutation or cross-module SQL. */
@Service
class CatalogTmdbImport {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final CatalogStore catalog;
    CatalogTmdbImport(JdbcTemplate jdbc, PlatformTransactionManager manager, CatalogStore catalog) {
        this.jdbc = jdbc; this.transactions = new TransactionTemplate(manager); this.catalog = catalog;
    }
    UUID existing(int tmdbId) {
        return existing(tmdbId,"MOVIE");
    }
    UUID existing(int tmdbId, String contentType) {
        var ids = jdbc.query("SELECT id FROM catalog_movies WHERE tmdb_id=? AND content_type=?", (rs,n) -> rs.getObject(1,UUID.class), tmdbId,contentType);
        return ids.isEmpty() ? null : ids.getFirst();
    }
    CatalogMovie create(TmdbDetails movie) {
        UUID id = UUID.randomUUID();
        try {
            transactions.executeWithoutResult(status -> {
                // Catalog revision triggers acquire this lock before domain rows. All
                // associations commit with the draft and become one coherent revision.
                jdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1 FOR UPDATE", Long.class);
                insert(id,movie,"MOVIE");
            });
        } catch (DataIntegrityViolationException conflict) {
            // A concurrent import is resolved by the database unique constraint.
            // The failed transaction has already rolled back its genres and movie.
            if (existing(movie.tmdbId()) != null) throw new CatalogProblem(409);
            throw new CatalogProblem(502);
        }
        return catalog.movie(id,false);
    }

    /** Caller holds the catalog revision lock and supplies the business transaction. */
    @org.springframework.transaction.annotation.Transactional(propagation=org.springframework.transaction.annotation.Propagation.MANDATORY)
    void insert(UUID id,TmdbDetails movie,String contentType) {
        jdbc.update("""
            INSERT INTO catalog_movies(id,title,synopsis,release_year,published,tmdb_id,release_date,
                runtime_minutes,poster_url,backdrop_url,vote_average,content_type)
            VALUES (?,?,?,?,false,?,?,?,?,?,?,?)
            """,id,movie.title(),movie.synopsis(),movie.releaseYear(),movie.tmdbId(),movie.releaseDate(),
                movie.runtimeMinutes(),movie.poster(),movie.backdrop(),movie.voteAverage(),contentType);
        for(TmdbGenre genre:movie.genres()) {
            var known=jdbc.query("SELECT id FROM catalog_genres WHERE tmdb_id=?",(rs,n)->rs.getObject(1,UUID.class),genre.tmdbId());
            UUID genreId=known.isEmpty()?jdbc.queryForObject("""
                INSERT INTO catalog_genres(id,name,tmdb_id) VALUES (?,?,?)
                ON CONFLICT (lower(name)) DO UPDATE SET tmdb_id=COALESCE(catalog_genres.tmdb_id,EXCLUDED.tmdb_id)
                RETURNING id
                """,UUID.class,UUID.randomUUID(),genre.name(),genre.tmdbId()):known.getFirst();
            jdbc.update("INSERT INTO catalog_movie_genres(movie_id,genre_id) VALUES (?,?) ON CONFLICT DO NOTHING",id,genreId);
        }
    }
}
