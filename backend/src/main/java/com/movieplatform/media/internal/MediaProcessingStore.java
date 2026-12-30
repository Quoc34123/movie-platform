package com.movieplatform.media.internal;

import com.movieplatform.media.MediaLibrary;
import com.movieplatform.media.PlayableAsset;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.time.Instant;

@Service
class MediaProcessingStore implements MediaLibrary {
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;
    private final MediaProcessingSettings settings;
    MediaProcessingStore(JdbcTemplate jdbc,PlatformTransactionManager manager,MediaProcessingSettings settings) {
        this.jdbc=jdbc; this.tx=new TransactionTemplate(manager); this.settings=settings;
    }
    Optional<ProcessingClaim> claim() {
        return tx.execute(status->{
            jdbc.update("UPDATE media_processing_attempts SET state='garbage' WHERE state='active' AND lease_until<=CURRENT_TIMESTAMP");
            jdbc.update("""
                UPDATE media_assets SET state='failed' WHERE state='processing'
                AND processing_lease_until<=CURRENT_TIMESTAMP AND processing_attempts>=3
                """);
            var rows=jdbc.query("""
                SELECT *,GREATEST(uploaded_at,processing_retry_at) AS queued_at FROM media_assets WHERE processing_attempts<3 AND
                ((state='uploaded' AND processing_retry_at<=CURRENT_TIMESTAMP) OR
                 (state='processing' AND processing_lease_until<=CURRENT_TIMESTAMP))
                ORDER BY processing_retry_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
                """,(rs,n)->new ProcessingClaim(rs.getObject("id",UUID.class),UUID.randomUUID(),
                    rs.getString("object_key"),rs.getString("verified_etag"),rs.getLong("expected_bytes"),
                    rs.getTimestamp("queued_at").toInstant()));
            if(rows.isEmpty()) return Optional.empty();
            var claim=rows.getFirst();
            jdbc.update("""
                UPDATE media_assets SET state='processing',processing_token=?,processing_attempts=processing_attempts+1,
                processing_lease_until=CURRENT_TIMESTAMP+(? * INTERVAL '1 millisecond') WHERE id=?
                """,claim.token(),settings.lease().toMillis(),claim.assetId());
            jdbc.update("INSERT INTO media_processing_attempts(token,asset_id,state,lease_until) VALUES (?,?,'active',CURRENT_TIMESTAMP+(? * INTERVAL '1 millisecond'))",
                    claim.token(),claim.assetId(),settings.lease().toMillis());
            return Optional.of(claim);
        });
    }
    boolean publish(ProcessingClaim claim) {
        return Boolean.TRUE.equals(tx.execute(status->{
            // Lock before checking wall-clock leases: transaction-start time can be stale after a lock wait.
            var owned=jdbc.query("SELECT id FROM media_assets WHERE id=? AND processing_token=? AND state='processing' FOR UPDATE",
                    (rs,n)->rs.getObject("id",UUID.class),claim.assetId(),claim.token());
            if(owned.isEmpty()) return false;
            int protectedAttempt=jdbc.update("""
                UPDATE media_processing_attempts SET state='published'
                WHERE token=? AND state='active' AND lease_until>clock_timestamp()
                """,claim.token());
            if(protectedAttempt!=1) return false;
            int changed=jdbc.update("""
                UPDATE media_assets SET state='ready',playable=true,manifest_key=?
                WHERE id=? AND processing_token=? AND state='processing' AND processing_lease_until>clock_timestamp()
                """,claim.prefix()+"master.m3u8",claim.assetId(),claim.token());
            if(changed!=1) status.setRollbackOnly();
            return changed==1;
        }));
    }
    void fail(ProcessingClaim claim,boolean retryable) {
        tx.executeWithoutResult(status->{
            jdbc.update("""
                UPDATE media_assets SET state=CASE WHEN ? AND processing_attempts<3 THEN 'uploaded' ELSE 'failed' END,
                processing_retry_at=CURRENT_TIMESTAMP+INTERVAL '1 minute'
                WHERE id=? AND processing_token=? AND state='processing' AND processing_lease_until>CURRENT_TIMESTAMP
                """,retryable,claim.assetId(),claim.token());
            jdbc.update("UPDATE media_processing_attempts SET state='garbage' WHERE token=? AND state='active'",claim.token());
        });
    }
    List<ProcessingGarbage> claimGarbage() {
        return tx.execute(status->jdbc.query("""
            WITH due AS (SELECT token FROM media_processing_attempts WHERE state='garbage' AND cleanup_retry_at<=CURRENT_TIMESTAMP
            ORDER BY cleanup_retry_at,token LIMIT 2 FOR UPDATE SKIP LOCKED)
            UPDATE media_processing_attempts SET cleanup_retry_at=CURRENT_TIMESTAMP+INTERVAL '5 minutes'
            WHERE token IN (SELECT token FROM due) RETURNING asset_id,token
            """,(rs,n)->new ProcessingGarbage(rs.getObject("asset_id",UUID.class),rs.getObject("token",UUID.class))));
    }
    void cleaned(UUID token) {
        jdbc.update("UPDATE media_processing_attempts SET cleanup_retry_at=CURRENT_TIMESTAMP+INTERVAL '24 hours' WHERE token=? AND state='garbage'",token);
    }
    List<UUID> claimPublishedWorkspaces() {
        return tx.execute(status->jdbc.query("""
            WITH due AS (SELECT token FROM media_processing_attempts WHERE state='published' AND workspace_cleaned_at IS NULL
            AND workspace_cleanup_retry_at<=CURRENT_TIMESTAMP ORDER BY token LIMIT 2 FOR UPDATE SKIP LOCKED)
            UPDATE media_processing_attempts SET workspace_cleanup_retry_at=CURRENT_TIMESTAMP+INTERVAL '5 minutes'
            WHERE token IN (SELECT token FROM due) RETURNING token
            """,(rs,n)->rs.getObject("token",UUID.class)));
    }
    void workspaceCleaned(UUID token) {
        jdbc.update("UPDATE media_processing_attempts SET workspace_cleaned_at=CURRENT_TIMESTAMP WHERE token=?",token);
    }
    @Override public Optional<PlayableAsset> findPlayable(UUID assetId) {
        return jdbc.query("SELECT id,movie_id,manifest_key,kind FROM media_assets WHERE id=? AND state='ready' AND playable",
                (rs,n)->new PlayableAsset(rs.getObject("id",UUID.class),rs.getObject("movie_id",UUID.class),rs.getString("manifest_key"),rs.getString("kind")),assetId).stream().findFirst();
    }
    @Override public Optional<PlayableAsset> findLatestFullMovie(UUID movieId) {
        return latest(movieId,"FULL");
    }
    @Override public Optional<PlayableAsset> findLatestTrailer(UUID movieId) { return latest(movieId,"TRAILER"); }
    private Optional<PlayableAsset> latest(UUID movieId,String kind) {
        return jdbc.query("SELECT id,movie_id,manifest_key,kind FROM media_assets WHERE movie_id=? AND kind=? AND state='ready' AND playable ORDER BY created_at DESC,id DESC LIMIT 1",
                (rs,n)->new PlayableAsset(rs.getObject("id",UUID.class),rs.getObject("movie_id",UUID.class),rs.getString("manifest_key"),rs.getString("kind")),movieId,kind).stream().findFirst();
    }
}

record ProcessingClaim(UUID assetId,UUID token,String key,String etag,long bytes,Instant queuedAt) {
    ProcessingClaim(UUID assetId,UUID token,String key,String etag,long bytes) { this(assetId,token,key,etag,bytes,Instant.now()); }
    String prefix() { return "hls/"+assetId+"/"+token+"/"; }
}
record ProcessingGarbage(UUID assetId,UUID token) {
    String prefix() { return "hls/"+assetId+"/"+token+"/"; }
}
