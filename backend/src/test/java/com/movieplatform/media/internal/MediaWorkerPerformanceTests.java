package com.movieplatform.media.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class MediaWorkerPerformanceTests {
    @TempDir Path root;

    @Test void defaultUploadsUseFourRequestsWithSegmentAndPlaylistBarriers() throws Exception {
        var store=mock(MediaProcessingStore.class);
        var storage=mock(MediaProcessingStorage.class);
        var transcoder=mock(FfmpegTranscoder.class);
        var claim=new ProcessingClaim(UUID.randomUUID(),UUID.randomUUID(),"original","etag",4);
        when(store.claim()).thenReturn(Optional.of(claim)); when(store.publish(claim)).thenReturn(true);
        doAnswer(call->{ Files.write(call.getArgument(3,Path.class),new byte[]{1}); return null; }).when(storage).download(anyString(),anyString(),anyLong(),any(),any());
        doAnswer(call->{ writeOutput(call.getArgument(1,Path.class),8); return null; }).when(transcoder).transcode(any(),any(),any());
        var started=new CountDownLatch(4); var release=new CountDownLatch(1);
        var active=new AtomicInteger(); var maximum=new AtomicInteger(); var segments=new AtomicInteger(); var playlists=new AtomicInteger();
        doAnswer(call->{
            String key=call.getArgument(0);
            int running=active.incrementAndGet(); maximum.accumulateAndGet(running,Math::max);
            try {
                if(key.endsWith(".ts")) { started.countDown(); assertThat(release.await(5,TimeUnit.SECONDS)).isTrue(); segments.incrementAndGet(); }
                else if(key.endsWith("master.m3u8")) { assertThat(segments.get()).isEqualTo(8); assertThat(playlists.get()).isEqualTo(2); }
                else { assertThat(segments.get()).isEqualTo(8); playlists.incrementAndGet(); }
            } finally { active.decrementAndGet(); }
            assertThat(Files.exists(call.getArgument(1,Path.class))).isTrue(); return null;
        }).when(storage).upload(anyString(),any(),anyString());
        try(var executor=Executors.newSingleThreadExecutor()) {
            Future<?> sweep=executor.submit(()->new MediaProcessingWorker(store,storage,transcoder,root.toString()).sweep());
            try { assertThat(started.await(2,TimeUnit.SECONDS)).as("four simultaneous segment uploads").isTrue(); }
            finally { release.countDown(); }
            sweep.get(10,TimeUnit.SECONDS);
        }
        assertThat(maximum.get()).isEqualTo(4);
        verify(store).publish(claim);
        try(var paths=Files.list(root)) { assertThat(paths.toList()).isEmpty(); }
    }

    @Test void twoHourThreeRenditionWorkspaceFitsRaisedFileQuota() throws Exception {
        for(int n=0;n<3607;n++) Files.writeString(root.resolve("file"+n),"x");
        assertThatCode(()->MediaProcessRunner.checkWorkspace(root)).doesNotThrowAnyException();
    }

    @Test void workspaceAcceptsElevenGiBAndRejectsTheNextByte() throws Exception {
        try(var file=java.nio.channels.FileChannel.open(root.resolve("sparse"),StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE,StandardOpenOption.SPARSE)) {
            file.position(11L*1024*1024*1024-1); file.write(java.nio.ByteBuffer.wrap(new byte[]{1}));
            assertThatCode(()->MediaProcessRunner.checkWorkspace(root)).doesNotThrowAnyException();
            file.position(11L*1024*1024*1024); file.write(java.nio.ByteBuffer.wrap(new byte[]{1}));
            assertThatThrownBy(()->MediaProcessRunner.checkWorkspace(root)).isInstanceOf(ProcessingFailure.class);
        }
    }

    @Test void configuredEncoderThreadsMustStayBounded() {
        var runner=mock(MediaProcessRunner.class);
        for(int threads:new int[]{0,9}) assertThatThrownBy(()->new FfmpegTranscoder("encode","probe",runner,threads)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test void preflightAcceptsTwoHoursAndRejectsPredictedOutputOverflow() {
        assertThatCode(()->FfmpegTranscoder.checkPredictedOutput(7200,3)).doesNotThrowAnyException();
        assertThatThrownBy(()->FfmpegTranscoder.checkPredictedOutput(8190,3)).isInstanceOf(ProcessingFailure.class);
    }

    @ParameterizedTest @ValueSource(ints={2,8})
    void configuredEncoderUsesBoundedCodecThreadsAndSequentialRenditions(int threads) throws Exception {
        var commands=new ArrayList<List<String>>();
        var runner=mock(MediaProcessRunner.class);
        when(runner.run(anyList(),any(),any())).thenAnswer(call->{
            List<String> command=call.getArgument(0);
            if(command.getFirst().equals("probe")) return "{\"format\":{\"duration\":\"7200\"},\"streams\":[{\"codec_type\":\"video\",\"width\":1920,\"height\":1080}]}";
            commands.add(command);
            Path playlist=Path.of(command.getLast());
            Files.writeString(playlist,"#EXTM3U\n#EXTINF:6,\nsegment00000.ts\n#EXT-X-ENDLIST\n");
            Files.writeString(playlist.resolveSibling("segment00000.ts"),"segment");
            return "";
        });
        Path output=Files.createDirectory(root.resolve("output"));
        FfmpegTranscoder transcoder=threads==2?new FfmpegTranscoder("encode","probe",runner):new FfmpegTranscoder("encode","probe",runner,threads);
        transcoder.transcode(root.resolve("input.mp4"),output,Instant.now().plusSeconds(20));
        assertThat(commands).hasSize(3);
        for(var command:commands) {
            for(int i=0;i<command.size()-1;i++) if(command.get(i).equals("-threads")) assertThat(command.get(i+1)).isEqualTo(Integer.toString(threads));
        }
        assertThat(output.resolve("master.m3u8")).exists();
    }

    @Test void stageMeasurementsUseFixedLabelsAndQueueStartsWhenEligible() throws Exception {
        var store=mock(MediaProcessingStore.class); var storage=mock(MediaProcessingStorage.class); var transcoder=mock(FfmpegTranscoder.class);
        var metrics=new SimpleMeterRegistry();
        var claim=new ProcessingClaim(UUID.randomUUID(),UUID.randomUUID(),"original","etag",4,Instant.now().minusSeconds(5));
        when(store.claim()).thenReturn(Optional.of(claim)); when(store.publish(claim)).thenReturn(true);
        doAnswer(call->{ Files.write(call.getArgument(3,Path.class),new byte[]{1}); return null; }).when(storage).download(anyString(),anyString(),anyLong(),any(),any());
        doAnswer(call->{ writeOutput(call.getArgument(1,Path.class),2); return null; }).when(transcoder).transcode(any(),any(),any());
        new MediaProcessingWorker(store,storage,transcoder,new HlsOutputUploader(storage,1),metrics,root.toString()).sweep();
        assertThat(metrics.getMeters()).hasSize(5);
        for(String stage:List.of("queue_wait","download","encode","upload","total")) {
            var timer=metrics.get("movie.media.processing.stage").tag("stage",stage).timer();
            assertThat(timer.count()).isEqualTo(1);
            assertThat(timer.getId().getTags()).hasSize(1);
        }
        assertThat(metrics.get("movie.media.processing.stage").tag("stage","queue_wait").timer().totalTime(TimeUnit.SECONDS)).isGreaterThanOrEqualTo(5);
    }

    static void writeOutput(Path output,int segments) throws Exception {
        for(String variant:List.of("360","720")) {
            Path directory=Files.createDirectory(output.resolve(variant));
            Files.writeString(directory.resolve("index.m3u8"),"#EXTM3U\n#EXT-X-ENDLIST\n");
            for(int n=0;n<segments/2;n++) Files.writeString(directory.resolve("segment"+n+".ts"),"segment");
        }
        Files.writeString(output.resolve("master.m3u8"),"#EXTM3U\n360/index.m3u8\n720/index.m3u8\n");
    }
}
