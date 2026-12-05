package com.movieplatform.media.internal;

import com.movieplatform.TestcontainersConfiguration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import java.util.ArrayList;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

@SpringBootTest
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class MediaProcessingWorkerTests {
    @Autowired JdbcTemplate jdbc;
    @Autowired MediaProcessingStore store;
    @TempDir Path work;
    MediaProcessingStorage storage;
    FfmpegTranscoder transcoder;
    UUID asset;
    @BeforeEach void fixture() throws Exception {
        jdbc.execute("TRUNCATE media_assets,media_processing_attempts");
        asset=UUID.randomUUID();
        jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,verified_etag,uploaded_at) VALUES (?,?,?,'uploaded',4,'video/mp4',?,'etag',CURRENT_TIMESTAMP)",asset,UUID.randomUUID(),UUID.randomUUID(),"originals/"+asset);
        storage=mock(MediaProcessingStorage.class); transcoder=mock(FfmpegTranscoder.class);
        doAnswer(call->{ Files.write(call.getArgument(3,Path.class),new byte[]{1,2,3,4}); return null; })
                .when(storage).download(anyString(),eq("etag"),eq(4L),any(),any());
        doAnswer(call->{ Path out=call.getArgument(1); Files.writeString(out.resolve("master.m3u8"),"#EXTM3U\nvariant.m3u8\n"); Files.writeString(out.resolve("variant.m3u8"),"#EXTM3U\n#EXT-X-ENDLIST\n"); return null; })
                .when(transcoder).transcode(any(),any(),any());
    }
    @Test void uploadsMasterLastAndPublishesOnlyAfterAllWrites() throws Exception {
        var names=new ArrayList<String>();
        doAnswer(call->{ assertThat(store.findPlayable(asset)).isEmpty(); names.add(call.getArgument(0)); return null; }).when(storage).upload(anyString(),any(),anyString());
        worker().sweep();
        assertThat(store.findPlayable(asset)).isPresent();
        assertThat(names).hasSize(2); assertThat(names.getLast()).endsWith("/master.m3u8");
        try(var files=Files.list(work)) { assertThat(files.toList()).isEmpty(); }
    }
    @Test void failedStorageIsRetryableAndGarbageCleanupCannotTouchPublishedOutput() throws Exception {
        doThrow(new ProcessingFailure(true)).when(storage).upload(anyString(),any(),anyString());
        worker().sweep();
        assertThat(store.findPlayable(asset)).isEmpty();
        assertThat(jdbc.queryForObject("SELECT state FROM media_assets WHERE id=?",String.class,asset)).isEqualTo("uploaded");
        var garbage=store.claimGarbage().getFirst();
        jdbc.update("UPDATE media_processing_attempts SET cleanup_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second'");
        doThrow(new ProcessingFailure(true)).when(storage).deletePrefix(garbage.prefix());
        worker().cleanup();
        assertThat(store.claimGarbage()).isEmpty();
        jdbc.update("UPDATE media_processing_attempts SET cleanup_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second'");
        doNothing().when(storage).deletePrefix(garbage.prefix()); worker().cleanup();
        assertThat(jdbc.queryForObject("SELECT cleanup_retry_at>CURRENT_TIMESTAMP+INTERVAL '23 hours' FROM media_processing_attempts WHERE token=?",Boolean.class,garbage.token())).isTrue();
        try(var files=Files.list(work)) { assertThat(files.toList()).isEmpty(); }
    }
    @Test void invalidInputFailsPermanentlyAndRemovesWorkspace() throws Exception {
        doThrow(new ProcessingFailure(false)).when(transcoder).transcode(any(),any(),any());
        worker().sweep();
        assertThat(jdbc.queryForObject("SELECT state FROM media_assets WHERE id=?",String.class,asset)).isEqualTo("failed");
        assertThat(store.findPlayable(asset)).isEmpty();
        try(var files=Files.list(work)) { assertThat(files.toList()).isEmpty(); }
    }
    @Test void uploadThatLosesLeaseCannotPublish() throws Exception {
        doAnswer(call->{ jdbc.update("UPDATE media_assets SET processing_lease_until=CURRENT_TIMESTAMP-INTERVAL '1 second'"); return null; }).when(storage).upload(anyString(),any(),anyString());
        worker().sweep();
        assertThat(store.findPlayable(asset)).isEmpty();
    }
    @Test void publishedWorkspaceLeftByCrashIsRemovedWithoutDeletingHls() throws Exception {
        var claim=store.claim().orElseThrow();
        Files.createDirectory(work.resolve(claim.token().toString()));
        Files.writeString(work.resolve(claim.token().toString()).resolve("input.mp4"),"leftover");
        assertThat(store.publish(claim)).isTrue();
        jdbc.update("UPDATE media_processing_attempts SET workspace_cleanup_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second'");
        worker().cleanup();
        assertThat(work.resolve(claim.token().toString())).doesNotExist();
        assertThat(store.findPlayable(asset)).isPresent();
        verify(storage,never()).deletePrefix(anyString());
    }
    private MediaProcessingWorker worker() { return new MediaProcessingWorker(store,storage,transcoder,work.toString()); }
}
