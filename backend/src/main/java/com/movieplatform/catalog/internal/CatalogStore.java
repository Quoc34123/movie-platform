package com.movieplatform.catalog.internal;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
class CatalogStore implements com.movieplatform.catalog.CatalogMovies, com.movieplatform.catalog.PublishedMovies {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate transactions;
    private final org.springframework.context.ApplicationEventPublisher events;

    CatalogStore(JdbcTemplate jdbc, PlatformTransactionManager manager) {
        this(jdbc,manager,event -> { });
    }
    @org.springframework.beans.factory.annotation.Autowired
    CatalogStore(JdbcTemplate jdbc, PlatformTransactionManager manager, org.springframework.context.ApplicationEventPublisher events) {
        this.jdbc=jdbc; this.transactions=new TransactionTemplate(manager); this.events=events;
    }
    @Override public void lockForMedia(UUID id) {
        var rows=jdbc.query("SELECT id FROM catalog_movies WHERE id=? FOR KEY SHARE",(rs,n)->rs.getObject(1,UUID.class),id);
        if(rows.isEmpty()) throw new com.movieplatform.catalog.CatalogContentNotFound();
    }

    @Override public boolean exists(UUID movieId) {
        return movieId != null && Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM catalog_movies WHERE id=?)", Boolean.class, movieId));
    }

    @Override public boolean isSeries(UUID id) {
        return id != null && Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM catalog_movies WHERE id=? AND content_type='SERIES')",Boolean.class,id));
    }

    @Override public List<com.movieplatform.catalog.PublishedMovie> findPublished(List<UUID> movieIds) {
        if (movieIds == null || movieIds.size() > 50) throw new IllegalArgumentException("Published lookup is bounded to 50 movies");
        if (movieIds.isEmpty()) return List.of();
        String placeholders=String.join(",",Collections.nCopies(movieIds.size(),"?"));
        return jdbc.query("SELECT id,title,release_year,content_type FROM catalog_movies m WHERE published AND (content_type<>'EPISODE' OR EXISTS(SELECT 1 FROM catalog_episodes e JOIN catalog_movies p ON p.id=e.series_id WHERE e.id=m.id AND p.published)) AND id IN ("+placeholders+")",
                (rs,n)->new com.movieplatform.catalog.PublishedMovie(rs.getObject("id",UUID.class),rs.getString("title"),rs.getObject("release_year",Integer.class),rs.getString("content_type")),movieIds.toArray());
    }

    GenrePage genres(int limit, UUID after) {
        if (limit < 1 || limit > 50) throw new CatalogProblem(400);
        String afterName = null;
        if (after != null) {
            var cursor = jdbc.query("SELECT name FROM catalog_genres WHERE id = ?", (rs, row) -> rs.getString("name"), after);
            if (cursor.isEmpty()) throw new CatalogProblem(400);
            afterName = cursor.getFirst();
        }
        String sql = "SELECT id, name FROM catalog_genres"
                + (after == null ? "" : " WHERE (lower(name), id) > (lower(?), ?)")
                + " ORDER BY lower(name), id LIMIT ?";
        List<CatalogGenre> rows = after == null
                ? jdbc.query(sql, (rs, row) -> new CatalogGenre(rs.getObject("id", UUID.class), rs.getString("name")), limit + 1)
                : jdbc.query(sql, (rs, row) -> new CatalogGenre(rs.getObject("id", UUID.class), rs.getString("name")), afterName, after, limit + 1);
        boolean more = rows.size() > limit;
        if (more) rows = rows.subList(0, limit);
        return new GenrePage(rows, more ? rows.getLast().id() : null);
    }

    AdminGenreUsage genreUsage(UUID id) {
        var rows = jdbc.query("""
                SELECT g.id,g.name,count(mg.movie_id) AS associated_content_count
                FROM catalog_genres g LEFT JOIN catalog_movie_genres mg ON mg.genre_id=g.id
                WHERE g.id=? GROUP BY g.id,g.name
                """, (rs,n) -> new AdminGenreUsage(rs.getObject("id",UUID.class),rs.getString("name"),
                        rs.getLong("associated_content_count")), id);
        if (rows.isEmpty()) throw new CatalogProblem(404);
        return rows.getFirst();
    }

    CatalogGenre createGenre(GenreInput input) {
        String name = validGenre(input);
        UUID id = UUID.randomUUID();
        try {
            jdbc.update("INSERT INTO catalog_genres (id, name) VALUES (?, ?)", id, name);
        } catch (DataIntegrityViolationException failure) {
            throw new CatalogProblem(409);
        }
        return new CatalogGenre(id, name);
    }

    CatalogGenre renameGenre(UUID id, GenreInput input) {
        String name = validGenre(input);
        try {
            transactions.executeWithoutResult(status -> {
                if (jdbc.update("UPDATE catalog_genres SET name = ? WHERE id = ?", name, id) == 0) throw new CatalogProblem(404);
            });
        } catch (DataIntegrityViolationException failure) {
            throw new CatalogProblem(409);
        }
        return new CatalogGenre(id, name);
    }

    void deleteGenre(UUID id) {
        try {
            transactions.executeWithoutResult(status -> {
                if (jdbc.update("DELETE FROM catalog_genres WHERE id = ?", id) == 0) throw new CatalogProblem(404);
            });
        } catch (DataIntegrityViolationException failure) {
            throw new CatalogProblem(409);
        }
    }

    CatalogMovie createMovie(MovieInput input) {
        ValidMovie valid = validMovie(input);
        UUID id = UUID.randomUUID();
        try {
            transactions.executeWithoutResult(status -> {
                verifyGenres(valid.genreIds());
                String type = input.contentType() == null ? "MOVIE" : input.contentType();
                if (!type.equals("MOVIE") && !type.equals("SERIES")) throw new CatalogProblem(400);
                jdbc.update("INSERT INTO catalog_movies (id, title, synopsis, release_year, published, content_type) VALUES (?, ?, ?, ?, ?, ?)",
                        id, valid.title(), valid.synopsis(), valid.releaseYear(), valid.published(),type);
                insertGenres(id, valid.genreIds());
            });
        } catch (DataIntegrityViolationException failure) {
            throw new CatalogProblem(400);
        }
        return movie(id, false);
    }

    CatalogMovie replaceMovie(UUID id, MovieInput input) {
        ValidMovie valid = validMovie(input);
        try {
            transactions.executeWithoutResult(status -> {
                jdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1 FOR UPDATE",Long.class);
                var types = jdbc.query("SELECT content_type FROM catalog_movies WHERE id=? FOR UPDATE",(rs,n)->rs.getString(1),id);
                if (types.isEmpty()) throw new CatalogProblem(404);
                if (types.getFirst().equals("EPISODE")) throw new CatalogProblem(400);
                if (input.contentType()!=null) {
                    if (!input.contentType().equals("MOVIE") && !input.contentType().equals("SERIES")) throw new CatalogProblem(400);
                    if (!input.contentType().equals(types.getFirst())) throw new CatalogProblem(409);
                }
                verifyGenres(valid.genreIds());
                if (jdbc.update("""
                        UPDATE catalog_movies SET title = ?, synopsis = ?, release_year = ?,
                        published = ?, updated_at = CURRENT_TIMESTAMP, sync_generation = sync_generation + 1 WHERE id = ?
                        """, valid.title(), valid.synopsis(), valid.releaseYear(), valid.published(), id) == 0) {
                    throw new CatalogProblem(404);
                }
                jdbc.update("DELETE FROM catalog_movie_genres WHERE movie_id = ?", id);
                insertGenres(id, valid.genreIds());
            });
        } catch (DataIntegrityViolationException failure) {
            throw new CatalogProblem(400);
        }
        return movie(id, false);
    }

    void deleteMovie(UUID id) {
        try {
            transactions.executeWithoutResult(status -> {
                jdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1 FOR UPDATE",Long.class);
                var rows=jdbc.query("SELECT id FROM catalog_movies WHERE id=? FOR UPDATE",(rs,n)->rs.getObject(1,UUID.class),id);
                if(rows.isEmpty()) throw new CatalogProblem(404);
                events.publishEvent(new com.movieplatform.catalog.CatalogContentDeletionRequested(id));
                if (jdbc.update("DELETE FROM catalog_movies WHERE id = ?", id) == 0) throw new CatalogProblem(404);
            });
        } catch (DataIntegrityViolationException conflict) { throw new CatalogProblem(409); }
    }

    CatalogMovie movie(UUID id, boolean publishedOnly) {
        String sql = "SELECT id, title, synopsis, release_year, published, created_at, tmdb_id, release_date, runtime_minutes, COALESCE(poster_url,(SELECT p.poster_url FROM catalog_episodes e JOIN catalog_movies p ON p.id=e.series_id WHERE e.id=catalog_movies.id)) AS poster_url, backdrop_url, vote_average, content_type FROM catalog_movies WHERE id = ?"
                + (publishedOnly ? " AND published AND (content_type<>'EPISODE' OR EXISTS(SELECT 1 FROM catalog_episodes e JOIN catalog_movies p ON p.id=e.series_id WHERE e.id=catalog_movies.id AND p.published))" : "");
        List<MovieRow> rows = jdbc.query(sql, CatalogStore::row, id);
        if (rows.isEmpty()) throw new CatalogProblem(404);
        return hydrate(rows).getFirst();
    }

    MoviePage movies(boolean publishedOnly, int limit, UUID before) {
        return filteredMovies(publishedOnly, limit, before, null, null);
    }

    MoviePage movies(boolean publishedOnly, int limit, UUID before, UUID genre) {
        return filteredMovies(publishedOnly, limit, before, genre, null);
    }

    MoviePage search(String query, int limit, UUID before) {
        return search(query,limit,before,null);
    }
    MoviePage search(String query, int limit, UUID before, String type) {
        if (type != null && !type.equals("MOVIE") && !type.equals("SERIES")) throw new CatalogProblem(400);
        if (query == null) throw new CatalogProblem(400);
        String text = query.strip();
        int length = text.codePointCount(0, text.length());
        if (length < 2 || length > 120 || controls(query) || unsafeUnicode(query)) throw new CatalogProblem(400);
        return filteredMovies(true, limit, before, null, text,type);
    }

    MoviePage movies(boolean publishedOnly, int limit, UUID before, UUID genre, String type) {
        if (type != null && !type.equals("MOVIE") && !type.equals("SERIES")) throw new CatalogProblem(400);
        return filteredMovies(publishedOnly,limit,before,genre,null,type);
    }

    private MoviePage filteredMovies(boolean publishedOnly, int limit, UUID before, UUID genre, String query) {
        return filteredMovies(publishedOnly,limit,before,genre,query,null);
    }
    private MoviePage filteredMovies(boolean publishedOnly, int limit, UUID before, UUID genre, String query, String type) {
        if (limit < 1 || limit > 50) throw new CatalogProblem(400);
        String condition = " AND content_type<>'EPISODE'" + (publishedOnly ? " AND published" : "")
                + (type == null ? "" : " AND content_type = ?")
                + (genre == null ? "" : " AND id IN (SELECT movie_id FROM catalog_movie_genres WHERE genre_id = ?)")
                + (query == null ? "" : " AND (search_document @@ plainto_tsquery('simple', ?) OR title % ?)");
        List<Object> parameters = new ArrayList<>();
        if (type != null) parameters.add(type);
        if (genre != null) parameters.add(genre);
        if (query != null) { parameters.add(query); parameters.add(query); }
        Instant cursorTime = null;
        if (before != null) {
            String cursorSql = "SELECT created_at FROM catalog_movies WHERE id = ?" + condition;
            List<Object> cursorParameters = new ArrayList<>();
            cursorParameters.add(before); cursorParameters.addAll(parameters);
            var cursor = jdbc.query(cursorSql, (rs, row) -> rs.getTimestamp("created_at").toInstant(), cursorParameters.toArray());
            if (cursor.isEmpty()) throw new CatalogProblem(400);
            cursorTime = cursor.getFirst();
        }
        String sql = "SELECT id, title, synopsis, release_year, published, created_at, tmdb_id, release_date, runtime_minutes, poster_url, backdrop_url, vote_average, content_type FROM catalog_movies WHERE 1=1"
                + condition
                + (before != null ? " AND (created_at, id) < (?, ?)" : "")
                + " ORDER BY created_at DESC, id DESC LIMIT ?";
        if (before != null) { parameters.add(Timestamp.from(cursorTime)); parameters.add(before); }
        parameters.add(limit + 1);
        List<MovieRow> rows = jdbc.query(sql, CatalogStore::row, parameters.toArray());
        boolean more = rows.size() > limit;
        if (more) rows = rows.subList(0, limit);
        List<CatalogMovie> items = hydrate(rows);
        return new MoviePage(items, more ? items.getLast().id() : null);
    }

    List<CatalogMovie> rankingCards(List<UUID> ids) {
        if(ids==null || ids.size()>50) throw new IllegalArgumentException("Ranking card lookup is bounded to 50 titles");
        if(ids.isEmpty()) return List.of();
        String placeholders=String.join(",",Collections.nCopies(ids.size(),"?"));
        var rows=jdbc.query("""
            SELECT id,title,synopsis,release_year,published,created_at,tmdb_id,release_date,runtime_minutes,
                   poster_url,backdrop_url,vote_average,content_type
            FROM catalog_movies WHERE published AND content_type IN ('MOVIE','SERIES') AND id IN (%s)
            """.formatted(placeholders),CatalogStore::row,ids.toArray());
        return hydrate(rows);
    }

    private List<CatalogMovie> hydrate(List<MovieRow> rows) {
        if (rows.isEmpty()) return List.of();
        List<UUID> ids = rows.stream().map(MovieRow::id).toList();
        String placeholders = String.join(",", Collections.nCopies(ids.size(), "?"));
        Map<UUID, List<CatalogGenre>> genresByMovie = new HashMap<>();
        jdbc.query("""
                SELECT mg.movie_id, g.id, g.name FROM catalog_movie_genres mg
                JOIN catalog_genres g ON g.id = mg.genre_id
                WHERE mg.movie_id IN (%s) ORDER BY lower(g.name), g.id
                """.formatted(placeholders), rs -> {
            UUID movieId = rs.getObject("movie_id", UUID.class);
            genresByMovie.computeIfAbsent(movieId, ignored -> new ArrayList<>())
                    .add(new CatalogGenre(rs.getObject("id", UUID.class), rs.getString("name")));
        }, ids.toArray());
        return rows.stream().map(row -> new CatalogMovie(row.id(), row.title(), row.synopsis(), row.releaseYear(),
                row.published(), List.copyOf(genresByMovie.getOrDefault(row.id(), List.of())), row.createdAt(),
                row.tmdbId(), row.releaseDate(), row.runtimeMinutes(), row.poster(), row.backdrop(),
                row.voteAverage()==null ? null : new CatalogRating(row.voteAverage(),"TMDB"),row.contentType())).toList();
    }

    private static MovieRow row(ResultSet rs, int ignored) throws SQLException {
        return new MovieRow(rs.getObject("id", UUID.class), rs.getString("title"), rs.getString("synopsis"),
                rs.getObject("release_year", Integer.class), rs.getBoolean("published"),
                rs.getTimestamp("created_at").toInstant(), rs.getObject("tmdb_id", Integer.class),
                rs.getObject("release_date", java.time.LocalDate.class), rs.getObject("runtime_minutes", Integer.class),
                rs.getString("poster_url"), rs.getString("backdrop_url"), rs.getObject("vote_average", Double.class), rs.getString("content_type"));
    }

    private void verifyGenres(List<UUID> ids) {
        for (UUID id : ids) {
            if (id == null || jdbc.queryForObject("SELECT count(*) FROM catalog_genres WHERE id = ?", Integer.class, id) != 1)
                throw new CatalogProblem(400);
        }
    }

    private void insertGenres(UUID movieId, List<UUID> ids) {
        for (UUID id : ids) jdbc.update("INSERT INTO catalog_movie_genres (movie_id, genre_id) VALUES (?, ?)", movieId, id);
    }

    private static String validGenre(GenreInput input) {
        if (input == null || input.name() == null) throw new CatalogProblem(400);
        String name = input.name().trim();
        if (name.isEmpty() || name.codePointCount(0, name.length()) > 60 || controls(name) || unsafeUnicode(name))
            throw new CatalogProblem(400);
        return name;
    }

    private static ValidMovie validMovie(MovieInput input) {
        if (input == null || input.title() == null || input.synopsis() == null || input.published() == null
                || input.genreIds() == null) throw new CatalogProblem(400);
        String title = input.title().trim();
        String synopsis = input.synopsis().trim();
        if (title.isEmpty() || title.codePointCount(0, title.length()) > 200 || controls(title) || unsafeUnicode(title)
                || synopsis.codePointCount(0, synopsis.length()) > 4000 || unsafeUnicode(synopsis)
                || input.releaseYear() != null && (input.releaseYear() < 1888 || input.releaseYear() > 2100)
                || input.genreIds().size() > 20 || input.genreIds().stream().anyMatch(id -> id == null)
                || new HashSet<>(input.genreIds()).size() != input.genreIds().size())
            throw new CatalogProblem(400);
        return new ValidMovie(title, synopsis, input.releaseYear(), input.published(), List.copyOf(input.genreIds()));
    }

    private static boolean controls(String value) {
        return value.codePoints().anyMatch(Character::isISOControl);
    }

    private static boolean unsafeUnicode(String value) {
        for (int i = 0; i < value.length(); i++) {
            char current = value.charAt(i);
            if (current == 0 || Character.isLowSurrogate(current)) return true;
            if (Character.isHighSurrogate(current)) {
                if (i + 1 == value.length() || !Character.isLowSurrogate(value.charAt(i + 1))) return true;
                i++;
            }
        }
        return false;
    }

    private record ValidMovie(String title, String synopsis, Integer releaseYear, boolean published, List<UUID> genreIds) { }
}
