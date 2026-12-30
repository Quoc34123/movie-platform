package com.movieplatform.catalog.internal;

import com.movieplatform.catalog.RankingCatalog;
import com.movieplatform.catalog.RankingMovie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
class CatalogRankingCatalog implements RankingCatalog {
    private final JdbcTemplate jdbc;
    private final CatalogStore store;
    CatalogRankingCatalog(JdbcTemplate jdbc,CatalogStore store) { this.jdbc=jdbc; this.store=store; }

    @Override public Optional<UUID> rankingTitle(UUID movieId) {
        return jdbc.query("""
            SELECT CASE WHEN m.content_type='EPISODE' THEN p.id ELSE m.id END AS title_id
            FROM catalog_movies m LEFT JOIN catalog_episodes e ON e.id=m.id
            LEFT JOIN catalog_movies p ON p.id=e.series_id
            WHERE m.id=? AND m.published
              AND (m.content_type<>'EPISODE' OR (p.published AND p.content_type='SERIES'))
            """,(rs,n)->rs.getObject("title_id",UUID.class),movieId).stream().findFirst();
    }
    @Override public List<RankingMovie> cards(List<UUID> ids) {
        return store.rankingCards(ids).stream().map(movie->new RankingMovie(movie.id(),movie.title(),movie.synopsis(),
            movie.releaseYear(),movie.published(),movie.genres().stream().map(g->new RankingMovie.Genre(g.id(),g.name())).toList(),
            movie.createdAt(),movie.tmdbId(),movie.releaseDate(),movie.runtimeMinutes(),movie.poster(),movie.backdrop(),
            movie.rating()==null?null:new RankingMovie.Rating(movie.rating().value(),movie.rating().source()),movie.contentType())).toList();
    }
}
