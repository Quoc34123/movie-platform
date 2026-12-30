package com.movieplatform.media.internal;

import com.movieplatform.TestcontainersConfiguration;
import com.movieplatform.media.MediaLibrary;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import java.util.UUID;
import java.util.concurrent.Executors;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class MediaProcessingTests {
    @Autowired JdbcTemplate jdbc;
    @Autowired MediaProcessingStore store;
    @Autowired MediaLibrary library;
    @Autowired MediaUploads uploads;
    UUID asset;
    @BeforeEach void fixture() {
        jdbc.execute("TRUNCATE media_processing_attempts,media_assets");
        asset=UUID.randomUUID();
        jdbc.update("""
            INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,verified_etag,uploaded_at)
            VALUES (?,?,?,'uploaded',4,'video/mp4',?,'etag',CURRENT_TIMESTAMP)
            """,asset,UUID.randomUUID(),UUID.randomUUID(),"originals/"+asset+".mp4");
    }
    @Test void onlyOneWorkerClaimsAndReadyIsPublishedAtomically() throws Exception {
        try(var pool=Executors.newFixedThreadPool(2)) {
            var first=pool.submit(()->store.claim()); var second=pool.submit(()->store.claim());
            var claims=java.util.stream.Stream.of(first.get(),second.get()).flatMap(java.util.Optional::stream).toList();
            assertThat(claims).hasSize(1);
            var claim=claims.getFirst();
            assertThat(uploads.asset(asset).state()).isEqualTo("processing");
            assertThat(library.findPlayable(asset)).isEmpty();
            assertThat(store.publish(claim)).isTrue();
            assertThat(library.findPlayable(asset)).hasValueSatisfying(value-> {
                assertThat(value.manifestKey()).isEqualTo("hls/"+asset+"/"+claim.token()+"/master.m3u8");
            });
            assertThat(uploads.complete(asset).state()).isEqualTo("ready");
            assertThat(store.publish(claim)).isFalse();
            assertThat(store.claimGarbage()).isEmpty();
        }
    }
    @Test void longProcessingLeaseProtectsBothAssetAndOutputUntilTheWorkerDeadline() {
        var claim=store.claim().orElseThrow();
        assertThat(jdbc.queryForObject("""
            SELECT a.processing_lease_until=p.lease_until
                AND a.processing_lease_until>clock_timestamp()+INTERVAL '6 hours'
                AND a.processing_lease_until<=clock_timestamp()+INTERVAL '6 hours 15 minutes'
            FROM media_assets a JOIN media_processing_attempts p ON p.token=a.processing_token
            WHERE a.id=? AND p.token=?
            """,Boolean.class,asset,claim.token())).isTrue();
        assertThat(store.claimGarbage()).isEmpty();
        assertThat(store.publish(claim)).isTrue();
    }
    @Test void expiredWorkerCannotPublishOrDamageReplacement() {
        var old=store.claim().orElseThrow(); expire();
        var replacement=store.claim().orElseThrow();
        assertThat(replacement.token()).isNotEqualTo(old.token());
        assertThat(store.publish(old)).isFalse();
        store.fail(old,false);
        assertThat(store.publish(replacement)).isTrue();
        assertThat(store.claimGarbage()).extracting(ProcessingGarbage::token).containsExactly(old.token());
        assertThat(library.findPlayable(asset)).isPresent();
    }
    @Test void retriesAreDurableAndStopAfterThreeIncludingCrashes() {
        var first=store.claim().orElseThrow(); store.fail(first,true);
        assertThat(uploads.complete(asset).state()).isEqualTo("uploaded");
        assertThat(store.claim()).isEmpty();
        jdbc.update("UPDATE media_assets SET processing_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second'");
        var second=store.claim().orElseThrow(); expire();
        var third=store.claim().orElseThrow(); expire();
        assertThat(store.claim()).isEmpty();
        assertThat(uploads.complete(asset).state()).isEqualTo("failed");
        assertThat(library.findPlayable(asset)).isEmpty();
        var garbage=new java.util.ArrayList<>(store.claimGarbage());
        assertThat(garbage).hasSize(2);
        garbage.addAll(store.claimGarbage());
        assertThat(garbage).extracting(ProcessingGarbage::token)
                .containsExactlyInAnyOrder(first.token(),second.token(),third.token());
    }
    @Test void permanentFailureAndGarbageCleanupAreLeasedAndReconciled() {
        var claim=store.claim().orElseThrow(); store.fail(claim,false);
        assertThat(uploads.asset(asset).state()).isEqualTo("failed");
        assertThat(store.claim()).isEmpty();
        assertThat(store.claimGarbage()).hasSize(1);
        assertThat(store.claimGarbage()).isEmpty();
        store.cleaned(claim.token());
        assertThat(store.claimGarbage()).isEmpty();
        jdbc.update("UPDATE media_processing_attempts SET cleanup_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second'");
        assertThat(store.claimGarbage()).hasSize(1);
    }
    @Test void leaseExpiryAlonePreventsPublication() {
        var claim=store.claim().orElseThrow(); expire();
        assertThat(store.publish(claim)).isFalse();
        assertThat(library.findPlayable(asset)).isEmpty();
        assertThat(uploads.complete(asset).state()).isEqualTo("processing");
    }
    @Test void publisherBlockedAcrossLeaseExpiryCannotPublishGarbage() throws Exception {
        var claim=store.claim().orElseThrow();
        jdbc.update("UPDATE media_assets SET processing_lease_until=clock_timestamp()+INTERVAL '2 seconds' WHERE id=?",asset);
        // claim() gives both rows the same deadline. Separate clock_timestamp() calls can leave
        // the attempt active when the asset expires, so the cleanup assertion would race its lease.
        jdbc.update("""
            UPDATE media_processing_attempts SET lease_until=(SELECT processing_lease_until FROM media_assets WHERE id=?)
            WHERE token=?
            """,asset,claim.token());
        assertThat(jdbc.queryForObject("""
            SELECT a.processing_lease_until=p.lease_until FROM media_assets a
            JOIN media_processing_attempts p ON p.token=a.processing_token WHERE a.id=?
            """,Boolean.class,asset)).as("asset and attempt share the production lease deadline").isTrue();
        try(var lock=jdbc.getDataSource().getConnection();var pool=Executors.newSingleThreadExecutor()) {
            lock.setAutoCommit(false);
            try(var statement=lock.prepareStatement("SELECT id FROM media_assets WHERE id=? FOR UPDATE")) { statement.setObject(1,asset); statement.executeQuery().close(); }
            var publishing=pool.submit(()->store.publish(claim));
            try {
                boolean blocked=false;
                for(int i=0;i<80;i++) {
                    blocked=jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%media_assets%')",Boolean.class);
                    if(blocked) break;
                    Thread.sleep(10);
                }
                assertThat(blocked).isTrue();
                while(!jdbc.queryForObject("SELECT clock_timestamp()>processing_lease_until FROM media_assets WHERE id=?",Boolean.class,asset)) Thread.sleep(30);
                assertThat(store.claim()).isEmpty();
            } finally { lock.commit(); }
            assertThat(publishing.get(5,java.util.concurrent.TimeUnit.SECONDS)).isFalse();
            assertThat(store.findPlayable(asset)).isEmpty();
            assertThat(store.claimGarbage()).extracting(ProcessingGarbage::token).contains(claim.token());
        }
    }
    private void expire() {
        jdbc.update("UPDATE media_assets SET processing_lease_until=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?",asset);
        jdbc.update("UPDATE media_processing_attempts SET lease_until=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE asset_id=?",asset);
    }
}
