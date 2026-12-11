package com.movieplatform.media.internal;

import com.movieplatform.catalog.CatalogMovies;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.util.UUID;
import java.util.List;

@Service
class MediaUploads {
    private static final java.util.Set<String> COMPLETED_STATES=java.util.Set.of("uploaded","processing","ready","failed");
    private final JdbcTemplate jdbc;
    private final CatalogMovies movies;
    private final MediaObjectStore objects;
    private final TransactionTemplate transactions;

    MediaUploads(JdbcTemplate jdbc, CatalogMovies movies, MediaObjectStore objects, PlatformTransactionManager manager) {
        this.jdbc = jdbc; this.movies = movies; this.objects = objects; this.transactions = new TransactionTemplate(manager);
    }

    UploadGrant create(UUID admin, UploadInput input) {
        if (admin == null || input == null || input.movieId() == null || input.bytes() == null
                || input.bytes() < 1 || input.bytes() > 1073741824L || !"video/mp4".equals(input.contentType())) throw new MediaProblem(400);
        String kind=input.kind()==null?"FULL":input.kind();
        if(!java.util.Set.of("FULL","TRAILER").contains(kind)) throw new MediaProblem(400);
        if (!movies.exists(input.movieId())) throw new MediaProblem(404);
        UUID id = UUID.randomUUID();
        String key = "originals/" + input.movieId() + "/" + id + ".mp4";
        // Signing is local, with explicit static credentials; no transaction is held across provider calls.
        SignedUpload signed = objects.grant(key, input.bytes(), input.contentType(), Duration.ofMinutes(10));
        jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,expected_bytes,content_type,object_key,kind) VALUES (?,?,?,?,?,?,?)",
                id, input.movieId(), admin, input.bytes(), input.contentType(), key,kind);
        return new UploadGrant(asset(id), signed.url(), signed.headers());
    }

    MediaAsset asset(UUID id) {
        var rows = jdbc.query("SELECT * FROM media_assets WHERE id=?", MediaUploads::row, id);
        if (rows.isEmpty()) throw new MediaProblem(404);
        return rows.getFirst();
    }

    MediaAsset complete(UUID id) {
        MediaAsset current = asset(id);
        if (COMPLETED_STATES.contains(current.state())) return current;
        if (!current.state().equals("pending_upload") || !unexpired(id)) throw new MediaProblem(409);
        String key = jdbc.queryForObject("SELECT object_key FROM media_assets WHERE id=?", String.class, id);
        StoredObject object = objects.head(key);
        if (object.bytes() != current.bytes() || !current.contentType().equals(object.contentType())
                || object.etag() == null || object.etag().isBlank() || object.etag().length() > 200) throw new MediaProblem(400);
        int changed = jdbc.update("""
                UPDATE media_assets SET state='uploaded', verified_etag=?, uploaded_at=CURRENT_TIMESTAMP
                WHERE id=? AND state='pending_upload' AND expires_at > CURRENT_TIMESTAMP
                """, object.etag(), id);
        MediaAsset result = asset(id);
        if (changed == 0 && !COMPLETED_STATES.contains(result.state())) throw new MediaProblem(409);
        return result;
    }

    private boolean unexpired(UUID id) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT expires_at > CURRENT_TIMESTAMP FROM media_assets WHERE id=?", Boolean.class, id));
    }

    List<CleanupUpload> claimCleanup() {
        return transactions.execute(status -> {
            jdbc.update("""
                    WITH due AS (
                        SELECT id FROM media_assets WHERE state='pending_upload'
                        AND created_at <= CURRENT_TIMESTAMP-INTERVAL '24 hours'
                        ORDER BY created_at,id LIMIT 10 FOR UPDATE SKIP LOCKED
                    ) UPDATE media_assets SET state='abandoned' WHERE id IN (SELECT id FROM due)
                    """);
            return jdbc.query("""
                    WITH due AS (
                        SELECT id FROM media_assets WHERE state='abandoned'
                        AND cleanup_retry_at <= CURRENT_TIMESTAMP
                        ORDER BY cleanup_retry_at,id LIMIT 10 FOR UPDATE SKIP LOCKED
                    ) UPDATE media_assets SET cleanup_retry_at=CURRENT_TIMESTAMP+INTERVAL '2 minutes'
                    WHERE id IN (SELECT id FROM due) RETURNING id, object_key
                    """, (rs, row) -> new CleanupUpload(rs.getObject("id", UUID.class), rs.getString("object_key")));
        });
    }

    void cleaned(UUID id) {
        // S3 may finish a PUT admitted before grant expiry after an earlier DELETE.
        // Retain tombstones and periodically reconcile their immutable, never-reused keys.
        jdbc.update("UPDATE media_assets SET cleanup_completed_at=CURRENT_TIMESTAMP, cleanup_retry_at=CURRENT_TIMESTAMP+INTERVAL '24 hours' WHERE id=? AND state='abandoned'", id);
    }

    private static MediaAsset row(ResultSet rs, int ignored) throws SQLException {
        return new MediaAsset(rs.getObject("id", UUID.class), rs.getObject("movie_id", UUID.class), rs.getString("state"),
                rs.getLong("expected_bytes"), rs.getString("content_type"), rs.getTimestamp("expires_at").toInstant(), rs.getTimestamp("created_at").toInstant(),rs.getString("kind"));
    }
}
