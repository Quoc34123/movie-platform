package com.movieplatform.media.internal;

import com.movieplatform.TestcontainersConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class MediaUploadTests {
    @Autowired MediaUploads uploads;
    @Autowired JdbcTemplate jdbc;
    @Autowired MediaProcessingStore processing;
    @MockitoBean MediaS3ObjectStore objects;
    UUID movie;
    UUID admin = UUID.randomUUID();

    @BeforeEach void fixtures() {
        jdbc.execute("TRUNCATE media_assets");
        movie = UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,synopsis,published) VALUES (?,'Media fixture','',false)", movie);
        when(objects.grant(anyString(), anyLong(), anyString(), any())).thenReturn(new SignedUpload("https://storage.example.test/signed", Map.of("If-None-Match", "*")));
        when(objects.head(anyString())).thenReturn(new StoredObject(4, "video/mp4", "fixture-etag"));
    }

    @Test void grantsAreBoundedAndServerChoosesPrivateKeys() {
        var before = Instant.now();
        var grant = create();
        assertThat(grant.asset().state()).isEqualTo("pending_upload");
        assertThat(grant.asset().bytes()).isEqualTo(4);
        assertThat(grant.asset().expiresAt()).isBetween(before.plusSeconds(3590), Instant.now().plusSeconds(3610));
        String key = key(grant.asset().id());
        assertThat(key).isEqualTo("originals/" + movie + "/" + grant.asset().id() + ".mp4");
        verify(objects).grant(eq(key), eq(4L), eq("video/mp4"), eq(Duration.ofMinutes(60)));
        for (Long bytes : List.of(0L, -1L, 1073741825L)) {
            assertProblem(400, () -> uploads.create(admin, new UploadInput(movie, bytes, "video/mp4")));
        }
        assertProblem(400, () -> uploads.create(admin, new UploadInput(movie, 4L, "text/html")));
        assertProblem(400, () -> uploads.create(admin, new UploadInput(null, 4L, "video/mp4")));
        assertProblem(404, () -> uploads.create(admin, new UploadInput(UUID.randomUUID(), 4L, "video/mp4")));
    }

    @Test void fullSeriesUploadsRejectBeforeSigningWhileTrailersAndEpisodeSourcesRemainAllowed() {
        jdbc.update("UPDATE catalog_movies SET content_type='SERIES' WHERE id=?",movie);
        assertProblem(400,()->uploads.create(admin,new UploadInput(movie,4L,"video/mp4")));
        assertProblem(400,()->uploads.createMultipart(admin,new MultipartInput(movie,4L,"video/mp4","FULL",null,"a".repeat(64))));
        verify(objects,never()).grant(anyString(),anyLong(),anyString(),any());
        verify(objects,never()).beginMultipart(anyString(),anyString(),anyString());
        assertThat(uploads.create(admin,new UploadInput(movie,4L,"video/mp4","TRAILER",null)).asset().kind()).isEqualTo("TRAILER");
        UUID episode=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,content_type) VALUES (?,'Episode','EPISODE')",episode);
        assertThat(uploads.create(admin,new UploadInput(episode,4L,"video/mp4")).asset().kind()).isEqualTo("FULL");
    }

    @Test void catalogDeletionWinningBeforeMediaLockCannotIssueAnOrphanUploadGrant() throws Exception {
        try(var lock=jdbc.getDataSource().getConnection();var pool=Executors.newSingleThreadExecutor()) {
            lock.setAutoCommit(false);
            try(var revision=lock.prepareStatement("SELECT revision FROM catalog_cache_state WHERE id=1 FOR UPDATE")) {revision.executeQuery().close();}
            try(var row=lock.prepareStatement("SELECT id FROM catalog_movies WHERE id=? FOR UPDATE")) {row.setObject(1,movie);row.executeQuery().close();}
            var creating=pool.submit(this::create);
            try {
                long until=System.nanoTime()+TimeUnit.SECONDS.toNanos(10);
                boolean blocked=false;
                while(System.nanoTime()<until) {
                    blocked=Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%FOR KEY SHARE%')",Boolean.class));
                    if(blocked) break;
                    Thread.sleep(10);
                }
                assertThat(blocked).isTrue();
                verify(objects,never()).grant(anyString(),anyLong(),anyString(),any());
                try(var delete=lock.prepareStatement("DELETE FROM catalog_movies WHERE id=?")) {delete.setObject(1,movie);delete.executeUpdate();}
                lock.commit();
                assertThatThrownBy(()->creating.get(10,TimeUnit.SECONDS)).hasRootCauseInstanceOf(com.movieplatform.catalog.CatalogContentNotFound.class);
                assertThat(jdbc.queryForObject("SELECT count(*) FROM media_assets WHERE movie_id=?",Integer.class,movie)).isZero();
            } finally { lock.rollback(); }
        }
    }

    @Test void completionVerifiesMetadataAndIsIdempotent() {
        var asset = create().asset();
        var completed = uploads.complete(asset.id());
        assertThat(completed.state()).isEqualTo("uploaded");
        assertThat(uploads.complete(asset.id())).isEqualTo(completed);
        verify(objects, times(1)).head(key(asset.id()));
        assertThat(jdbc.queryForObject("SELECT verified_etag FROM media_assets WHERE id=?", String.class, asset.id())).isEqualTo("fixture-etag");
    }

    @Test void wrongSizeTypeOrMissingObjectNeverBecomeUploaded() {
        var asset = create().asset();
        when(objects.head(anyString())).thenReturn(new StoredObject(5, "video/mp4", "etag"));
        assertProblem(400, () -> uploads.complete(asset.id()));
        when(objects.head(anyString())).thenReturn(new StoredObject(4, "text/html", "etag"));
        assertProblem(400, () -> uploads.complete(asset.id()));
        when(objects.head(anyString())).thenThrow(new MediaProblem(409));
        assertProblem(409, () -> uploads.complete(asset.id()));
        assertThat(uploads.asset(asset.id()).state()).isEqualTo("pending_upload");
    }

    @Test void expiryIsCheckedAgainAfterTheStorageCall() {
        var asset = create().asset();
        when(objects.head(anyString())).thenAnswer(call -> {
            jdbc.update("UPDATE media_assets SET expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?", asset.id());
            return new StoredObject(4, "video/mp4", "etag");
        });
        assertProblem(409, () -> uploads.complete(asset.id()));
        assertThat(uploads.asset(asset.id()).state()).isEqualTo("pending_upload");
    }

    @Test void storageFailureIsRetryableWithoutChangingState() {
        var asset = create().asset();
        when(objects.head(anyString())).thenThrow(new MediaProblem(503));
        assertProblem(503, () -> uploads.complete(asset.id()));
        assertThat(uploads.asset(asset.id()).state()).isEqualTo("pending_upload");
        doReturn(new StoredObject(4, "video/mp4", "etag")).when(objects).head(anyString());
        assertThat(uploads.complete(asset.id()).state()).isEqualTo("uploaded");
    }

    @Test void concurrentCompletionsConvergeOnOneUploadedAsset() throws Exception {
        var asset = create().asset();
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(() -> uploads.complete(asset.id()));
            var second = executor.submit(() -> uploads.complete(asset.id()));
            assertThat(first.get(5, TimeUnit.SECONDS).state()).isEqualTo("uploaded");
            assertThat(second.get(5, TimeUnit.SECONDS).state()).isEqualTo("uploaded");
        }
    }
    @org.junit.jupiter.params.ParameterizedTest
    @org.junit.jupiter.params.provider.ValueSource(strings={"processing","ready","failed"})
    void concurrentCompletionRemainsIdempotentAfterWorkerAdvances(String state) throws Exception {
        var asset=create().asset();
        var waiting=new java.util.concurrent.CountDownLatch(1);
        var release=new java.util.concurrent.CountDownLatch(1);
        var calls=new java.util.concurrent.atomic.AtomicInteger();
        doAnswer(call->{
            if(calls.getAndIncrement()==0) { waiting.countDown(); if(!release.await(5,TimeUnit.SECONDS)) throw new AssertionError("HEAD not released"); }
            return new StoredObject(4,"video/mp4","fixture-etag");
        }).when(objects).head(anyString());
        try(var pool=Executors.newSingleThreadExecutor()) {
            var first=pool.submit(()->uploads.complete(asset.id()));
            try {
                assertThat(waiting.await(5,TimeUnit.SECONDS)).isTrue();
                assertThat(uploads.complete(asset.id()).state()).isEqualTo("uploaded");
                var claim=processing.claim().orElseThrow();
                if(state.equals("ready")) assertThat(processing.publish(claim)).isTrue();
                if(state.equals("failed")) processing.fail(claim,false);
            } finally { release.countDown(); }
            assertThat(first.get(5,TimeUnit.SECONDS).state()).isEqualTo(state);
        }
    }

    @Test void cleanupWaits24HoursAndRetainsUploadedAssets() {
        var pending = create().asset();
        var uploaded = create().asset();
        uploads.complete(uploaded.id());
        jdbc.update("UPDATE media_assets SET created_at=CURRENT_TIMESTAMP-INTERVAL '23 hours' WHERE id=?", pending.id());
        assertThat(uploads.claimCleanup()).isEmpty();
        jdbc.update("UPDATE media_assets SET created_at=CURRENT_TIMESTAMP-INTERVAL '25 hours'");
        var claims = uploads.claimCleanup();
        assertThat(claims).extracting(CleanupUpload::id).containsExactly(pending.id());
        assertThat(uploads.asset(pending.id()).state()).isEqualTo("abandoned");
        assertThat(uploads.asset(uploaded.id()).state()).isEqualTo("uploaded");
        assertThat(uploads.claimCleanup()).isEmpty();
    }

    @Test void cleanupFailureAndCrashRemainDurablyRetryable() {
        var asset = create().asset();
        jdbc.update("UPDATE media_assets SET created_at=CURRENT_TIMESTAMP-INTERVAL '25 hours' WHERE id=?", asset.id());
        var cleanup = new MediaUploadCleanup(uploads, objects, objects);
        doThrow(new MediaProblem(503)).when(objects).delete(anyString());
        cleanup.sweep();
        assertThat(uploads.asset(asset.id()).state()).isEqualTo("abandoned");
        assertThat(jdbc.queryForObject("SELECT cleanup_completed_at IS NULL FROM media_assets WHERE id=?", Boolean.class, asset.id())).isTrue();
        jdbc.update("UPDATE media_assets SET cleanup_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?", asset.id());
        doAnswer(call -> {
            assertThat(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            return null;
        }).when(objects).delete(anyString());
        cleanup.sweep(); cleanup.sweep();
        verify(objects, times(2)).delete(key(asset.id()));
        assertThat(jdbc.queryForObject("SELECT cleanup_completed_at IS NOT NULL FROM media_assets WHERE id=?", Boolean.class, asset.id())).isTrue();
    }

    @Test void cleanupWinningDuringHeadPreventsUploadCompletion() {
        var asset = create().asset();
        when(objects.head(anyString())).thenAnswer(call -> {
            assertThat(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            jdbc.update("UPDATE media_assets SET created_at=CURRENT_TIMESTAMP-INTERVAL '25 hours' WHERE id=?", asset.id());
            assertThat(uploads.claimCleanup()).hasSize(1);
            return new StoredObject(4, "video/mp4", "etag");
        });
        assertProblem(409, () -> uploads.complete(asset.id()));
        assertThat(uploads.asset(asset.id()).state()).isEqualTo("abandoned");
    }

    @Test void competingCleanupClaimersDoNotTakeTheSameLease() throws Exception {
        create();
        jdbc.update("UPDATE media_assets SET created_at=CURRENT_TIMESTAMP-INTERVAL '25 hours'");
        try (var executor = Executors.newFixedThreadPool(2)) {
            var first = executor.submit(uploads::claimCleanup);
            var second = executor.submit(uploads::claimCleanup);
            int count = first.get(5, TimeUnit.SECONDS).size() + second.get(5, TimeUnit.SECONDS).size();
            assertThat(count).isEqualTo(1);
        }
    }

    @Test void libraryPaginatesFiltersAndNeverCallsStorage() {
        var a = uploads.create(admin, new UploadInput(movie, 4L, "video/mp4", "FULL", "Episode_100%.mp4")).asset();
        var b = uploads.create(admin, new UploadInput(movie, 4L, "video/mp4", "TRAILER", "Trailer.mp4")).asset();
        jdbc.update("UPDATE media_assets SET created_at='2026-01-01T00:00:00Z'");
        clearInvocations(objects);
        var first = uploads.list(1, null, null, null, movie, null);
        var second = uploads.list(1, first.nextCursor(), null, null, movie, null);
        assertThat(first.items()).hasSize(1);
        assertThat(second.items()).hasSize(1);
        assertThat(second.nextCursor()).isNull();
        assertThat(first.items().getFirst().id()).isNotEqualTo(second.items().getFirst().id());
        assertThat(uploads.list(20,null,"TRAILER","pending_upload",movie,null).items()).extracting(MediaAsset::id).containsExactly(b.id());
        assertThat(uploads.list(20,null,null,null,movie,"  100%  ").items()).extracting(MediaAsset::id).containsExactly(a.id());
        assertThat(uploads.list(20,null,null,null,movie,a.id().toString().substring(0,12)).items()).hasSize(1);
        assertThat(uploads.list(20,null,null,null,movie,"missing").items()).isEmpty();
        verifyNoInteractions(objects);
        for(int limit : new int[]{0,51}) assertProblem(400,()->uploads.list(limit,null,null,null,null,null));
        assertProblem(400,()->uploads.list(20,UUID.randomUUID(),null,null,null,null));
        assertProblem(400,()->uploads.list(20,null,"IMAGE",null,null,null));
        assertProblem(400,()->uploads.list(20,null,null,"invalid",null,null));
        assertProblem(400,()->uploads.list(20,null,null,null,null,"x".repeat(101)));
    }

    @Test void originalNamesAreOptionalValidatedAndNeverUsedAsKeys() {
        var legacy = create().asset();
        assertThat(legacy.fileName()).isNull();
        assertThat(legacy.uploadedAt()).isNull();
        var named = uploads.create(admin,new UploadInput(movie,4L,"video/mp4","FULL","\uD83C\uDFAC".repeat(255))).asset();
        assertThat(named.fileName()).isEqualTo("\uD83C\uDFAC".repeat(255));
        assertThat(key(named.id())).isEqualTo("originals/"+movie+"/"+named.id()+".mp4");
        assertThat(uploads.complete(named.id()).uploadedAt()).isNotNull();
        for(String name : List.of(" ","a/b.mp4","a\\b.mp4","bad\n.mp4","x".repeat(256),String.valueOf((char)0xD800)))
            assertProblem(400,()->uploads.create(admin,new UploadInput(movie,4L,"video/mp4","FULL",name)));
    }

    @Test void deletionImmediatelyRevokesPlaybackAndHidesTheAsset() {
        var asset=create().asset();
        uploads.complete(asset.id());
        var claim=processing.claim().orElseThrow();
        assertThat(processing.publish(claim)).isTrue();
        assertThat(processing.findPlayable(asset.id())).isPresent();

        var deleting=uploads.requestDeletion(asset.id());

        assertThat(deleting.state()).isEqualTo("deleting");
        assertThat(processing.findPlayable(asset.id())).isEmpty();
        assertThat(uploads.list(20,null,null,null,movie,null).items()).extracting(MediaAsset::id).doesNotContain(asset.id());
    }

    @Test void deletionIsIdempotentAndMissingAssetsReturnNotFound() {
        var asset=create().asset();
        assertThat(uploads.requestDeletion(asset.id()).state()).isEqualTo("deleting");
        assertThat(uploads.requestDeletion(asset.id()).state()).isEqualTo("deleting");
        assertProblem(404,()->uploads.requestDeletion(UUID.randomUUID()));
    }

    @Test void deletionCleanupWaitsForAnActiveProcessingLease() {
        var asset=create().asset();
        uploads.complete(asset.id());
        var claim=processing.claim().orElseThrow();
        uploads.requestDeletion(asset.id());

        assertThat(uploads.claimCleanup()).isEmpty();
        assertThat(processing.publish(claim)).isFalse();
        processing.fail(claim,true);
        assertThat(uploads.claimCleanup()).extracting(CleanupUpload::id).containsExactly(asset.id());
    }

    @Test void deletionWaitsForPendingGrantAndReconcilesDeletedTombstones() {
        var asset=create().asset();
        uploads.requestDeletion(asset.id());
        assertThat(uploads.claimCleanup()).isEmpty();
        jdbc.update("UPDATE media_assets SET expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?",asset.id());
        assertThat(uploads.claimCleanup()).extracting(CleanupUpload::id).containsExactly(asset.id());
    }

    @Test void deletionCleanupRemovesSourceAndHlsThenReconcilesTheTombstone() {
        var asset=create().asset();
        uploads.complete(asset.id());
        var claim=processing.claim().orElseThrow();
        assertThat(processing.publish(claim)).isTrue();
        uploads.requestDeletion(asset.id());
        var cleanup=new MediaUploadCleanup(uploads,objects,objects);

        cleanup.sweep();
        assertThat(uploads.asset(asset.id()).state()).isEqualTo("deleted");
        verify(objects).delete(key(asset.id()));
        verify(objects).deletePrefix("hls/"+asset.id()+"/");
        assertThat(uploads.claimCleanup()).isEmpty();

        jdbc.update("UPDATE media_assets SET cleanup_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?",asset.id());
        cleanup.sweep();
        verify(objects,times(2)).delete(key(asset.id()));
        verify(objects,times(2)).deletePrefix("hls/"+asset.id()+"/");
    }

    @Test void deletionStorageFailureStaysPendingAndRetries() {
        var asset=create().asset();
        uploads.requestDeletion(asset.id());
        jdbc.update("UPDATE media_assets SET expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?",asset.id());
        var cleanup=new MediaUploadCleanup(uploads,objects,objects);
        doThrow(new MediaProblem(503)).doNothing().when(objects).delete(key(asset.id()));

        cleanup.sweep();
        assertThat(uploads.asset(asset.id()).state()).isEqualTo("deleting");
        jdbc.update("UPDATE media_assets SET cleanup_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?",asset.id());
        cleanup.sweep();
        assertThat(uploads.asset(asset.id()).state()).isEqualTo("deleted");
        verify(objects,times(2)).delete(key(asset.id()));
    }

    @Test void multipartValidatesPartsFingerprintExpiryAndCompletionRecovery() {
        when(objects.beginMultipart(anyString(),anyString(),anyString())).thenReturn("provider-upload");
        when(objects.listParts(anyString(),anyString())).thenReturn(List.of());
        when(objects.grantPart(anyString(),anyString(),anyInt(),anyLong(),any())).thenReturn(new SignedUpload("https://storage.example.test/part",Map.of("content-length","4")));
        String fingerprint="a".repeat(64);
        var grant=uploads.createMultipart(admin,new MultipartInput(movie,4L,"video/mp4","FULL",null,fingerprint));
        UUID id=grant.asset().id(); String key=key(id);
        assertThat(grant.partSize()).isEqualTo(16777216);
        assertThat(grant.parts()).hasSize(1);
        assertProblem(409,()->uploads.refreshMultipart(id,new MultipartFingerprint("b".repeat(64))));
        assertProblem(409,()->uploads.completeMultipart(id));
        when(objects.listParts(key,"provider-upload")).thenReturn(List.of(new ProviderPart(1,3,"etag")));
        assertProblem(400,()->uploads.completeMultipart(id));
        when(objects.listParts(key,"provider-upload")).thenReturn(List.of(new ProviderPart(1,4,"etag"),new ProviderPart(1,4,"etag")));
        assertProblem(400,()->uploads.completeMultipart(id));
        when(objects.listParts(key,"provider-upload")).thenReturn(List.of(new ProviderPart(1,4,"etag")));
        doThrow(new MediaProblem(503)).when(objects).completeMultipart(anyString(),anyString(),anyList());
        when(objects.head(key)).thenReturn(new StoredObject(4,"video/mp4","final",id.toString()));
        assertThat(uploads.completeMultipart(id).state()).isEqualTo("uploaded");
        assertThat(uploads.completeMultipart(id).state()).isEqualTo("uploaded");
        assertProblem(409,()->uploads.refreshMultipart(id,new MultipartFingerprint(fingerprint)));
        var expired=uploads.createMultipart(admin,new MultipartInput(movie,4L,"video/mp4","FULL",null,fingerprint));
        jdbc.update("UPDATE media_assets SET expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?",expired.asset().id());
        assertProblem(409,()->uploads.refreshMultipart(expired.asset().id(),new MultipartFingerprint(fingerprint)));
        new MediaUploadCleanup(uploads,objects,objects).sweep();
        verify(objects).abortMultipart(key(expired.asset().id()),"provider-upload");
    }

    @Test void initialMultipartRefreshFailureRetainsRetryablePendingSourceForCleanup() {
        when(objects.beginMultipart(anyString(),anyString(),anyString())).thenReturn("provider-upload");
        when(objects.listParts(anyString(),anyString())).thenThrow(new MediaProblem(503));
        assertProblem(503,()->uploads.createMultipart(admin,new MultipartInput(movie,4L,"video/mp4","FULL",null,"a".repeat(64))));
        verify(objects,never()).abortMultipart(anyString(),anyString());
        UUID source=jdbc.queryForObject("SELECT id FROM media_assets WHERE movie_id=? AND state='pending_upload'",UUID.class,movie);
        assertThat(uploads.list(20,null,null,null,movie,null).items()).extracting(MediaAsset::id).containsExactly(source);
        jdbc.update("UPDATE media_assets SET expires_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?",source);
        doThrow(new MediaProblem(503)).doNothing().when(objects).abortMultipart(anyString(),eq("provider-upload"));
        var cleanup=new MediaUploadCleanup(uploads,objects,objects);
        cleanup.sweep();
        assertThat(jdbc.queryForObject("SELECT cleanup_completed_at IS NULL FROM media_assets WHERE id=?",Boolean.class,source)).isTrue();
        jdbc.update("UPDATE media_assets SET cleanup_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?",source);
        cleanup.sweep();
        verify(objects,times(2)).abortMultipart(anyString(),eq("provider-upload"));
        assertThat(jdbc.queryForObject("SELECT cleanup_completed_at IS NOT NULL FROM media_assets WHERE id=?",Boolean.class,source)).isTrue();
    }

    private UploadGrant create() { return uploads.create(admin, new UploadInput(movie, 4L, "video/mp4")); }
    private String key(UUID id) { return jdbc.queryForObject("SELECT object_key FROM media_assets WHERE id=?", String.class, id); }
    private void assertProblem(int status, Runnable action) {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(MediaProblem.class, problem -> assertThat(problem.status()).isEqualTo(status));
    }
}
