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
import java.util.HashSet;
import java.util.List;
import java.util.UUID;

@Service
class CatalogListStore {
    private final JdbcTemplate jdbc;
    private final CatalogStore movies;
    private final TransactionTemplate transactions;

    CatalogListStore(JdbcTemplate jdbc, CatalogStore movies, PlatformTransactionManager manager) {
        this.jdbc = jdbc;
        this.movies = movies;
        this.transactions = new TransactionTemplate(manager);
    }

    CatalogListPage<CatalogListSummary> publicLists(int limit, UUID before) {
        return page(true, limit, before);
    }

    CatalogListPage<CatalogListAdmin> adminLists(int limit, UUID before) {
        CatalogListPage<CatalogListSummary> page = page(false, limit, before);
        return new CatalogListPage<>(page.items().stream().map(item -> adminList(item.id())).toList(), page.nextCursor());
    }

    private CatalogListPage<CatalogListSummary> page(boolean publishedOnly, int limit, UUID before) {
        if (limit < 1 || limit > 50) throw new CatalogProblem(400);
        Instant cursorTime = null;
        if (before != null) {
            var times = jdbc.query("SELECT created_at FROM catalog_lists WHERE id = ?" + (publishedOnly ? " AND published" : ""),
                    (rs, row) -> rs.getTimestamp(1).toInstant(), before);
            if (times.isEmpty()) throw new CatalogProblem(400);
            cursorTime = times.getFirst();
        }
        String sql = "SELECT id, slug, name, description FROM catalog_lists WHERE 1=1"
                + (publishedOnly ? " AND published" : "")
                + (before == null ? "" : " AND (created_at, id) < (?, ?)")
                + " ORDER BY created_at DESC, id DESC LIMIT ?";
        List<CatalogListSummary> rows = before == null
                ? jdbc.query(sql, CatalogListStore::summary, limit + 1)
                : jdbc.query(sql, CatalogListStore::summary, Timestamp.from(cursorTime), before, limit + 1);
        boolean more = rows.size() > limit;
        if (more) rows = rows.subList(0, limit);
        return new CatalogListPage<>(rows, more ? rows.getLast().id() : null);
    }

    CatalogListPublic publicList(String slug) {
        var rows = jdbc.query("SELECT id, slug, name, description FROM catalog_lists WHERE slug = ? AND published",
                CatalogListStore::summary, slug);
        if (rows.isEmpty()) throw new CatalogProblem(404);
        CatalogListSummary list = rows.getFirst();
        List<UUID> ids = jdbc.query("""
                SELECT lm.movie_id FROM catalog_list_movies lm
                JOIN catalog_movies m ON m.id = lm.movie_id
                WHERE lm.list_id = ? AND m.published AND m.content_type<>'EPISODE' ORDER BY lm.position
                """, (rs, row) -> rs.getObject(1, UUID.class), list.id());
        List<CatalogMovie> items = new ArrayList<>();
        for (UUID id : ids) {
            try { items.add(movies.movie(id, true)); }
            catch (CatalogProblem missingAfterConcurrentUnpublish) { /* omission is safe */ }
        }
        return new CatalogListPublic(list.id(), list.slug(), list.name(), list.description(), List.copyOf(items));
    }

    CatalogListAdmin adminList(UUID id) {
        var rows = jdbc.query("SELECT id, slug, name, description, published FROM catalog_lists WHERE id = ?",
                (rs, row) -> new ListRow(rs.getObject("id", UUID.class), rs.getString("slug"), rs.getString("name"),
                        rs.getString("description"), rs.getBoolean("published")), id);
        if (rows.isEmpty()) throw new CatalogProblem(404);
        ListRow item = rows.getFirst();
        return new CatalogListAdmin(item.id(), item.slug(), item.name(), item.description(), item.published(), membership(id));
    }

    CatalogListAdmin create(CatalogListInput input) {
        ValidList valid = valid(input);
        UUID id = UUID.randomUUID();
        try {
            transactions.executeWithoutResult(status -> {
                verifyMovies(valid.movieIds());
                jdbc.update("INSERT INTO catalog_lists(id,slug,name,description,published) VALUES (?,?,?,?,?)",
                        id, valid.slug(), valid.name(), valid.description(), valid.published());
                insertMembership(id, valid.movieIds());
            });
        } catch (DataIntegrityViolationException conflict) {
            throw integrityProblem(conflict);
        }
        return adminList(id);
    }

    CatalogListAdmin replace(UUID id, CatalogListInput input) {
        ValidList valid = valid(input);
        try {
            transactions.executeWithoutResult(status -> {
                // Match the revision-before-domain lock order used by statement triggers.
                jdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1 FOR UPDATE", Long.class);
                var locked = jdbc.query("SELECT id FROM catalog_lists WHERE id = ? FOR UPDATE",
                        (rs, row) -> rs.getObject(1, UUID.class), id);
                if (locked.isEmpty()) throw new CatalogProblem(404);
                verifyMovies(valid.movieIds());
                jdbc.update("UPDATE catalog_lists SET slug = ?, name = ?, description = ?, published = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
                        valid.slug(), valid.name(), valid.description(), valid.published(), id);
                jdbc.update("DELETE FROM catalog_list_movies WHERE list_id = ?", id);
                insertMembership(id, valid.movieIds());
            });
        } catch (DataIntegrityViolationException conflict) {
            throw integrityProblem(conflict);
        }
        return adminList(id);
    }

    void delete(UUID id) {
        transactions.executeWithoutResult(status -> {
            if (jdbc.update("DELETE FROM catalog_lists WHERE id = ?", id) == 0) throw new CatalogProblem(404);
        });
    }

    private List<UUID> membership(UUID id) {
        return jdbc.query("SELECT movie_id FROM catalog_list_movies WHERE list_id = ? ORDER BY position",
                (rs, row) -> rs.getObject(1, UUID.class), id);
    }

    private void verifyMovies(List<UUID> ids) {
        for (UUID id : ids) {
            if (jdbc.queryForObject("SELECT count(*) FROM catalog_movies WHERE id = ? AND content_type<>'EPISODE'", Integer.class, id) != 1)
                throw new CatalogProblem(400);
        }
    }

    private void insertMembership(UUID list, List<UUID> movies) {
        for (int i = 0; i < movies.size(); i++)
            jdbc.update("INSERT INTO catalog_list_movies(list_id,movie_id,position) VALUES (?,?,?)", list, movies.get(i), i + 1);
    }

    private static CatalogProblem integrityProblem(DataIntegrityViolationException failure) {
        if (failure.getMostSpecificCause() instanceof SQLException sql && "23503".equals(sql.getSQLState()))
            return new CatalogProblem(400); // a referenced movie disappeared before membership insert
        return new CatalogProblem(409);
    }

    private static ValidList valid(CatalogListInput input) {
        if (input == null || input.slug() == null || input.name() == null || input.published() == null || input.movieIds() == null)
            throw new CatalogProblem(400);
        String name = input.name().trim();
        String description = input.description() == null ? null : input.description().trim();
        if (!input.slug().matches("[a-z0-9]+(-[a-z0-9]+)*") || input.slug().length() > 80
                || name.isEmpty() || name.length() > 120 || badText(name)
                || description != null && (description.length() > 1000 || badText(description))
                || input.movieIds().size() > 100 || input.movieIds().stream().anyMatch(id -> id == null)
                || new HashSet<>(input.movieIds()).size() != input.movieIds().size()) throw new CatalogProblem(400);
        return new ValidList(input.slug(), name, description, input.published(), List.copyOf(input.movieIds()));
    }

    private static boolean badText(String text) {
        if (text.codePoints().anyMatch(Character::isISOControl)) return true;
        for (int i = 0; i < text.length(); i++) {
            char value = text.charAt(i);
            if (Character.isLowSurrogate(value)) return true;
            if (Character.isHighSurrogate(value)) {
                if (i + 1 == text.length() || !Character.isLowSurrogate(text.charAt(i + 1))) return true;
                i++;
            }
        }
        return false;
    }

    private static CatalogListSummary summary(ResultSet rs, int ignored) throws SQLException {
        return new CatalogListSummary(rs.getObject("id", UUID.class), rs.getString("slug"), rs.getString("name"), rs.getString("description"));
    }

    private record ListRow(UUID id, String slug, String name, String description, boolean published) { }
    private record ValidList(String slug, String name, String description, boolean published, List<UUID> movieIds) { }
}
