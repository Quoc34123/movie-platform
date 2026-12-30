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

    @org.springframework.transaction.annotation.Transactional
    UploadGrant create(UUID admin, UploadInput input) {
        validate(admin,input);
        UUID id = UUID.randomUUID();
        String key = "originals/" + input.movieId() + "/" + id + ".mp4";
        SignedUpload signed = objects.grant(key, input.bytes(), input.contentType(), Duration.ofMinutes(60));
        jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,expected_bytes,content_type,object_key,kind,file_name) VALUES (?,?,?,?,?,?,?,?)",
                id, input.movieId(), admin, input.bytes(), input.contentType(), key,input.kind()==null?"FULL":input.kind(),input.fileName());
        return new UploadGrant(asset(id), signed.url(), signed.headers());
    }

    private void validate(UUID admin, UploadInput input) {
        if (admin == null || input == null || input.movieId() == null || input.bytes() == null
                || input.bytes() < 1 || input.bytes() > 1073741824L || !"video/mp4".equals(input.contentType())) throw new MediaProblem(400);
        String kind=input.kind()==null?"FULL":input.kind();
        if(!java.util.Set.of("FULL","TRAILER").contains(kind)) throw new MediaProblem(400);
        validateFileName(input.fileName());
        if (!movies.exists(input.movieId())) throw new MediaProblem(404);
        movies.lockForMedia(input.movieId());
        if ("FULL".equals(kind) && movies.isSeries(input.movieId())) throw new MediaProblem(400);
    }

    private static final long PART_SIZE=16L*1024*1024;
    private static void fingerprint(String value) {
        if(value==null || !value.matches("[0-9a-f]{64}")) throw new MediaProblem(400);
    }
    MultipartGrant createMultipart(UUID admin, MultipartInput input) {
        UUID id=transactions.execute(status -> {
            if(input==null) throw new MediaProblem(400);
            validate(admin,input.upload()); fingerprint(input.sourceFingerprint());
            UUID created=UUID.randomUUID(); String key="originals/"+input.movieId()+"/"+created+".mp4";
            String uploadId=objects.beginMultipart(key,input.contentType(),created.toString());
            try {
                jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,expected_bytes,content_type,object_key,kind,file_name,multipart_upload_id,source_fingerprint,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP+INTERVAL '2 hours')",
                    created,input.movieId(),admin,input.bytes(),input.contentType(),key,input.kind()==null?"FULL":input.kind(),input.fileName(),uploadId,input.sourceFingerprint());
            } catch(RuntimeException failure) { try { objects.abortMultipart(key,uploadId); } catch(RuntimeException ignored) { } throw failure; }
            return created;
        });
        // Keep the pending source durable if the provider cannot issue the first part grants.
        // Its expiry and cleanup worker retain a retry path for aborting the multipart upload.
        return refreshMultipart(id,new MultipartFingerprint(input.sourceFingerprint()));
    }
    MultipartGrant refreshMultipart(UUID id, MultipartFingerprint input) {
        if(input==null) throw new MediaProblem(400);
        fingerprint(input.sourceFingerprint());
        return transactions.execute(status -> {
            var session=lockSession(id);
            if(!session.asset().state().equals("pending_upload") || !unexpired(id) || session.uploadId()==null || !input.sourceFingerprint().equals(session.fingerprint())) throw new MediaProblem(409);
            var listed=objects.listParts(session.key(),session.uploadId());
            var parts=validateParts(session.asset().bytes(),listed,false);
            var grants=new java.util.ArrayList<MultipartPart>();
            int count=(int)((session.asset().bytes()+PART_SIZE-1)/PART_SIZE);
            for(int n=1;n<=count;n++) {
                long length=Math.min(PART_SIZE,session.asset().bytes()-(n-1)*PART_SIZE);
                boolean uploaded=parts.containsKey(n);
                var signed=uploaded?null:objects.grantPart(session.key(),session.uploadId(),n,length,Duration.ofMinutes(30));
                grants.add(new MultipartPart(n,length,uploaded,signed==null?null:signed.url(),signed==null?java.util.Map.of():signed.headers()));
            }
            if(!unexpired(id)) throw new MediaProblem(409);
            return new MultipartGrant(session.asset(),PART_SIZE,List.copyOf(grants));
        });
    }
    MediaAsset completeMultipart(UUID id) {
        return transactions.execute(status -> {
            var session=lockSession(id);
            if(session.uploadId()==null) throw new MediaProblem(409);
            if(COMPLETED_STATES.contains(session.asset().state())) return session.asset();
            if(!session.asset().state().equals("pending_upload") || !unexpired(id)) throw new MediaProblem(409);
            try {
                var listed=objects.listParts(session.key(),session.uploadId());
                var validated=validateParts(session.asset().bytes(),listed,true);
                objects.completeMultipart(session.key(),session.uploadId(),validated.values().stream().toList());
            } catch(MediaProblem failure) {
                // A lost completion response (or missing upload after successful completion) is recoverable only via verified HEAD.
                if(failure.status()!=503 && failure.status()!=409) throw failure;
                try { verifiedMultipartHead(session); } catch(MediaProblem missing) { throw failure; }
            }
            var object=verifiedMultipartHead(session);
            if(!unexpired(id)) throw new MediaProblem(409);
            if(jdbc.update("UPDATE media_assets SET state='uploaded',verified_etag=?,uploaded_at=CURRENT_TIMESTAMP WHERE id=? AND expires_at>clock_timestamp()",object.etag(),id)!=1) throw new MediaProblem(409);
            return asset(id);
        });
    }
    private StoredObject verifiedMultipartHead(MultipartSession session) {
        var object=objects.head(session.key());
        if(object.bytes()!=session.asset().bytes() || !session.asset().contentType().equals(object.contentType()) || !session.asset().id().toString().equals(object.identity()) || object.etag()==null || object.etag().isBlank() || object.etag().length()>200) throw new MediaProblem(400);
        return object;
    }
    private java.util.SortedMap<Integer,ProviderPart> validateParts(long bytes,List<ProviderPart> listed,boolean complete) {
        int count=(int)((bytes+PART_SIZE-1)/PART_SIZE); var result=new java.util.TreeMap<Integer,ProviderPart>();
        for(var part:listed) {
            int n=part.partNumber();
            if(n<1 || n>count || part.bytes()!=Math.min(PART_SIZE,bytes-(n-1)*PART_SIZE) || part.etag()==null || part.etag().isBlank() || part.etag().length()>200 || result.putIfAbsent(n,part)!=null) throw new MediaProblem(400);
        }
        if(complete && result.size()!=count) throw new MediaProblem(409);
        return result;
    }
    private record MultipartSession(MediaAsset asset,String key,String uploadId,String fingerprint) { }
    private MultipartSession lockSession(UUID id) {
        var rows=jdbc.query("SELECT * FROM media_assets WHERE id=? FOR UPDATE",(rs,n)->new MultipartSession(row(rs,n),rs.getString("object_key"),rs.getString("multipart_upload_id"),rs.getString("source_fingerprint")),id);
        if(rows.isEmpty()) throw new MediaProblem(404);
        return rows.getFirst();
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
        var sql = new StringBuilder("SELECT * FROM media_assets WHERE state NOT IN ('deleting','deleted')");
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

    MediaAsset requestDeletion(UUID id) {
        return transactions.execute(status -> {
            jdbc.update("UPDATE media_assets SET state='deleting',playable=false,cleanup_retry_at=CURRENT_TIMESTAMP,cleanup_completed_at=NULL WHERE id=? AND state NOT IN ('deleting','deleted')",id);
            return asset(id);
        });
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
        if("MULTIPART".equals(current.uploadMode())) throw new MediaProblem(409);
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
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT expires_at > clock_timestamp() FROM media_assets WHERE id=?", Boolean.class, id));
    }

    List<CleanupUpload> claimCleanup() {
        return transactions.execute(status -> {
            jdbc.update("""
                    WITH due AS (
                        SELECT id FROM media_assets WHERE state='pending_upload'
                        AND ((multipart_upload_id IS NOT NULL AND expires_at<=CURRENT_TIMESTAMP) OR (multipart_upload_id IS NULL AND created_at <= CURRENT_TIMESTAMP-INTERVAL '24 hours'))
                        ORDER BY created_at,id LIMIT 10 FOR UPDATE SKIP LOCKED
                    ) UPDATE media_assets SET state='abandoned' WHERE id IN (SELECT id FROM due)
                    """);
            return jdbc.query("""
                    WITH due AS (
                        SELECT asset.id FROM media_assets asset WHERE
                        ((asset.state='abandoned' AND asset.cleanup_retry_at<=CURRENT_TIMESTAMP)
                         OR (asset.state='deleting' AND (asset.uploaded_at IS NOT NULL OR asset.expires_at<=CURRENT_TIMESTAMP)
                             AND asset.cleanup_retry_at<=CURRENT_TIMESTAMP
                             AND NOT EXISTS (SELECT 1 FROM media_processing_attempts attempt
                                             WHERE attempt.asset_id=asset.id AND attempt.state='active' AND attempt.lease_until>CURRENT_TIMESTAMP))
                         OR (asset.state='deleted' AND asset.cleanup_retry_at<=CURRENT_TIMESTAMP))
                        ORDER BY asset.cleanup_retry_at,asset.id LIMIT 10 FOR UPDATE OF asset SKIP LOCKED
                    ) UPDATE media_assets SET cleanup_retry_at=CURRENT_TIMESTAMP+INTERVAL '2 minutes'
                    WHERE id IN (SELECT id FROM due) RETURNING id,object_key,state,multipart_upload_id
                    """, (rs, row) -> new CleanupUpload(rs.getObject("id", UUID.class), rs.getString("object_key"),
                    !"abandoned".equals(rs.getString("state")),rs.getString("multipart_upload_id")));
        });
    }

    void cleaned(CleanupUpload upload) {
        if(upload.deletion()) {
            jdbc.update("UPDATE media_assets SET state='deleted',playable=false,cleanup_completed_at=CURRENT_TIMESTAMP,cleanup_retry_at=CURRENT_TIMESTAMP+INTERVAL '24 hours' WHERE id=? AND state IN ('deleting','deleted')",upload.id());
        } else {
            // S3 may finish a PUT admitted before grant expiry after an earlier DELETE.
            // Retain tombstones and periodically reconcile their immutable, never-reused keys.
            jdbc.update("UPDATE media_assets SET cleanup_completed_at=CURRENT_TIMESTAMP, cleanup_retry_at=CURRENT_TIMESTAMP+INTERVAL '24 hours' WHERE id=? AND state='abandoned'", upload.id());
        }
    }

    private static MediaAsset row(ResultSet rs, int ignored) throws SQLException {
        return new MediaAsset(rs.getObject("id", UUID.class), rs.getObject("movie_id", UUID.class), rs.getString("state"),
                rs.getLong("expected_bytes"), rs.getString("content_type"), rs.getTimestamp("expires_at").toInstant(), rs.getTimestamp("created_at").toInstant(),rs.getString("kind"),rs.getString("file_name"),rs.getTimestamp("uploaded_at")==null?null:rs.getTimestamp("uploaded_at").toInstant(),rs.getString("multipart_upload_id")==null?"SINGLE":"MULTIPART");
    }
}
