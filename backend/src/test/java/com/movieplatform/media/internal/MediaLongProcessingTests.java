package com.movieplatform.media.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class MediaLongProcessingTests {
    @TempDir Path work;

    @Test void processingTimeoutIsBoundedAndLeaseIncludesCleanupGrace() {
        assertThat(new MediaProcessingSettings(Duration.ofHours(2)).lease()).isEqualTo(Duration.ofHours(2).plusMinutes(15));
        for(Duration invalid:List.of(Duration.ZERO,Duration.ofSeconds(59),Duration.ofHours(25)))
            assertThatThrownBy(()->new MediaProcessingSettings(invalid)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test void deadlineFailureIdentifiesTimeoutAndRemainsRetryable() {
        assertThatThrownBy(()->ProcessingFailure.checkDeadline(Instant.now().minusSeconds(1)))
                .isInstanceOfSatisfying(ProcessingFailure.class,failure->{
                    assertThat(failure.retryable()).isTrue();
                    assertThat(failure.getMessage()).contains("deadline exceeded");
                });
    }

    @Test void configuredBudgetIsSharedByDownloadEncodingAndUpload() throws Exception {
        var store=mock(MediaProcessingStore.class);
        var storage=mock(MediaProcessingStorage.class);
        var transcoder=mock(FfmpegTranscoder.class);
        var uploader=mock(HlsOutputUploader.class);
        var claim=new ProcessingClaim(UUID.randomUUID(),UUID.randomUUID(),"original","etag",4);
        when(store.claim()).thenReturn(Optional.of(claim));
        when(store.publish(claim)).thenReturn(true);
        var settings=new MediaProcessingSettings(Duration.ofHours(2));
        Instant started=Instant.now();
        new MediaProcessingWorker(store,storage,transcoder,uploader,new io.micrometer.core.instrument.simple.SimpleMeterRegistry(),
                work.toString(),settings).sweep();
        var deadline=org.mockito.ArgumentCaptor.forClass(Instant.class);
        verify(storage).download(eq("original"),eq("etag"),eq(4L),any(),deadline.capture());
        assertThat(deadline.getValue()).isBetween(started.plus(settings.timeout()),Instant.now().plus(settings.timeout()));
        verify(transcoder).transcode(any(),any(),eq(deadline.getValue()));
        verify(uploader).upload(eq(claim.prefix()),any(),eq(deadline.getValue()));
        verify(store).publish(claim);
    }

    @Test void twoHourMovieKeepsItsProcessingBudgetAcrossAllRenditions() throws Exception {
        var store=mock(MediaProcessingStore.class);
        var storage=mock(MediaProcessingStorage.class);
        var runner=mock(MediaProcessRunner.class);
        var claim=new ProcessingClaim(UUID.randomUUID(),UUID.randomUUID(),"original","etag",4);
        when(store.claim()).thenReturn(Optional.of(claim));
        when(store.publish(claim)).thenReturn(true);
        doAnswer(call->{ Files.write(call.getArgument(3,Path.class),new byte[]{1}); return null; })
                .when(storage).download(anyString(),anyString(),anyLong(),any(),any());
        Instant started=Instant.now();
        when(runner.run(anyList(),any(),any())).thenAnswer(call->{
            List<String> command=call.getArgument(0);
            if(command.getFirst().equals("probe")) return "{\"format\":{\"duration\":\"7200\"},\"streams\":[{\"codec_type\":\"video\",\"width\":1920,\"height\":1080}]}";
            Instant deadline=call.getArgument(2);
            assertThat(Duration.between(started,deadline)).as("long movies must survive encoding beyond the old 20 minute limit")
                    .isGreaterThanOrEqualTo(Duration.ofHours(5));
            Path playlist=Path.of(command.getLast());
            Files.writeString(playlist,"#EXTM3U\n#EXTINF:6,\nsegment00000.ts\n#EXT-X-ENDLIST\n");
            Files.writeString(playlist.resolveSibling("segment00000.ts"),"segment");
            return "";
        });
        new MediaProcessingWorker(store,storage,new FfmpegTranscoder("encode","probe",runner),work.toString()).sweep();
        verify(store).publish(claim);
        verify(store,never()).fail(any(),anyBoolean());
        verify(runner,times(4)).run(anyList(),any(),any());
    }
}
