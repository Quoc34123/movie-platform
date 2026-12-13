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
        validateFileName(input.fileName());
        if (!movies.exists(input.movieId())) throw new MediaProblem(404);
        UUID id = UUID.randomUUID();
        String key = "originals/" + input.movieId() + "/" + id + ".mp4";
        // Signing is local, with explicit static credentials; no transaction is held across provider calls.
        SignedUpload signed = objects.grant(key, input.bytes(), input.contentType(), Duration.ofMinutes(10));
        jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,expected_bytes,content_type,object_key,kind,file_name) VALUES (?,?,?,?,?,?,?,?)",
                id, input.movieId(), admin, input.bytes(), input.contentType(), key,kind,input.fileName());
        return new UploadGrant(asset(id), signed.url(), signed.headers());
    }

    MediaAsset asset(UUID id) {
        var rows = jdbc.query("SELECT * FROM media_assets WHERE id=?", MediaUploads::row, id);
        if (rows.isEmpty()) throw new MediaProblem(404);
        return rows.getFirst();
    }

    MediaAssetPage list(int limit, UUID before, String kind, String state, UUID movieId, String query) {
        String q = query == null ? null : query.strip();
        if (limit < 1 || limit > 50
                || (kind != null && !java.util.Set.of("FULL", "TRAILER").contains(kind))
                || (state != null && !java.util.Set.of("pending_upload", "uploaded", "processing", "ready", "failed", "abandoned").contains(state))
                || (q != null && q.codePointCount(0,q.length()) > 100)) throw new MediaProblem(400);
        var sql = new StringBuilder("SELECT * FROM media_assets WHERE 1=1");
        var args = new java.util.ArrayList<Object>();
        if (before != null) {
            var cursor = jdbc.query("SELECT created_at FROM media_assets WHERE id=?", (rs,n)->rs.getTimestamp(1),before);
            if(cursor.isEmpty()) throw new MediaProblem(400);
            sql.append(" AND (created_at,id) < (?,?)"); args.add(cursor.getFirst()); args.add(before);
        }
        if(kind != null) { sql.append(" AND kind=?"); args.add(kind); }
        if(state != null) { sql.append(" AND state=?"); args.add(state); }
        if(movieId != null) { sql.append(" AND movie_id=?"); args.add(movieId); }
        if(q != null && !q.isEmpty()) {
            sql.append(" AND (strpos(lower(coalesce(file_name,'')),lower(?))>0 OR strpos(id::text,lower(?))>0)");
            args.add(q); args.add(q);
        }
        sql.append(" ORDER BY created_at DESC,id DESC LIMIT ?"); args.add(limit+1);
        var rows = jdbc.query(sql.toString(), MediaUploads::row,args.toArray());
        boolean more = rows.size() > limit;
        var items = List.copyOf(rows.subList(0,Math.min(limit,rows.size())));
        return new MediaAssetPage(items,more ? items.getLast().id() : null);
    }

    private static void validateFileName(String name) {
        if(name == null) return;
        if(name.isBlank() || name.codePointCount(0,name.length()) > 255) throw new MediaProblem(400);
        for(int i=0;i<name.length();) {
            char c=name.charAt(i);
            if(Character.isSurrogate(c) && (!Character.isHighSurrogate(c) || i+1>=name.length() || !Character.isLowSurrogate(name.charAt(i+1)))) throw new MediaProblem(400);
            int cp=name.codePointAt(i);
            if(cp=='/' || cp=='\\' || Character.isISOControl(cp)) throw new MediaProblem(400);
            i+=Character.charCount(cp);
        }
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
                rs.getLong("expected_bytes"), rs.getString("content_type"), rs.getTimestamp("expires_at").toInstant(), rs.getTimestamp("created_at").toInstant(),rs.getString("kind"),rs.getString("file_name"),rs.getTimestamp("uploaded_at")==null?null:rs.getTimestamp("uploaded_at").toInstant());
    }
}
