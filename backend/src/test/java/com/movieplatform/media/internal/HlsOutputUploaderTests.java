package com.movieplatform.media.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.time.Instant;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class HlsOutputUploaderTests {
    @TempDir Path output;

    @Test void failedUploadDrainsActiveWritesAndStopsBeforePlaylists() throws Exception {
        var store=mock(MediaProcessingStore.class); var transcoder=mock(FfmpegTranscoder.class);
        var claim=new ProcessingClaim(java.util.UUID.randomUUID(),java.util.UUID.randomUUID(),"original","etag",4);
        when(store.claim()).thenReturn(java.util.Optional.of(claim));
        doAnswer(call->{ MediaWorkerPerformanceTests.writeOutput(call.getArgument(1,Path.class),8); return null; }).when(transcoder).transcode(any(),any(),any());
        var storage=mock(MediaProcessingStorage.class);
        doAnswer(call->{ Files.writeString(call.getArgument(3,Path.class),"input"); return null; }).when(storage).download(anyString(),anyString(),anyLong(),any(),any());
        var secondStarted=new CountDownLatch(1); var failed=new CountDownLatch(1); var release=new CountDownLatch(1);
        var uploads=new AtomicInteger();
        doAnswer(call->{
            uploads.incrementAndGet();
            Path file=call.getArgument(1);
            if(file.endsWith("360/segment0.ts")) {
                assertThat(secondStarted.await(5,TimeUnit.SECONDS)).isTrue(); failed.countDown(); throw new ProcessingFailure(true);
            }
            secondStarted.countDown();
            boolean interrupted=false;
            while(true) {
                try { release.await(); break; }
                catch(InterruptedException ignored) { interrupted=true; }
            }
            assertThat(file).exists();
            if(interrupted) Thread.currentThread().interrupt();
            return null;
        }).when(storage).upload(anyString(),any(),anyString());
        try(var executor=Executors.newSingleThreadExecutor()) {
            Future<?> upload=executor.submit(()->new MediaProcessingWorker(store,storage,transcoder,new HlsOutputUploader(storage,2),
                    new io.micrometer.core.instrument.simple.SimpleMeterRegistry(),output.toString()).sweep());
            try {
                assertThat(failed.await(5,TimeUnit.SECONDS)).isTrue();
                assertThatThrownBy(()->upload.get(300,TimeUnit.MILLISECONDS)).isInstanceOf(TimeoutException.class);
                assertThat(output.resolve(claim.token().toString())).exists();
            } finally { release.countDown(); }
            upload.get(5,TimeUnit.SECONDS);
        }
        assertThat(uploads.get()).isEqualTo(2);
        verify(store,never()).publish(any()); verify(store).fail(claim,true);
        try(var paths=Files.list(output)) { assertThat(paths.toList()).isEmpty(); }
    }

    @Test void outputFileLimitAllows4096AndRejects4097BeforeStorage() throws Exception {
        var storage=mock(MediaProcessingStorage.class);
        Files.writeString(output.resolve("master.m3u8"),"master");
        for(int n=0;n<4095;n++) Files.writeString(output.resolve("segment"+n+".ts"),"x");
        new HlsOutputUploader(storage,8).upload("attempt/",output,Instant.now().plusSeconds(20));
        verify(storage,times(4096)).upload(anyString(),any(),anyString());
        clearInvocations(storage);
        Files.writeString(output.resolve("extra.ts"),"x");
        assertThatThrownBy(()->new HlsOutputUploader(storage,8).upload("attempt/",output,Instant.now().plusSeconds(20))).isInstanceOf(ProcessingFailure.class);
        verifyNoInteractions(storage);
    }

    @Test void outputByteLimitAllowsTenGiBAndRejectsTheNextByteBeforeStorage() throws Exception {
        var storage=mock(MediaProcessingStorage.class);
        Files.writeString(output.resolve("master.m3u8"),"m");
        Path segment=output.resolve("segment.ts");
        try(var channel=java.nio.channels.FileChannel.open(segment,StandardOpenOption.CREATE_NEW,StandardOpenOption.WRITE,StandardOpenOption.SPARSE)) {
            channel.position(10L*1024*1024*1024-2); channel.write(java.nio.ByteBuffer.wrap(new byte[]{1}));
            new HlsOutputUploader(storage,1).upload("attempt/",output,Instant.now().plusSeconds(20));
            verify(storage,times(2)).upload(anyString(),any(),anyString()); clearInvocations(storage);
            channel.position(10L*1024*1024*1024-1); channel.write(java.nio.ByteBuffer.wrap(new byte[]{1}));
            assertThatThrownBy(()->new HlsOutputUploader(storage,1).upload("attempt/",output,Instant.now().plusSeconds(20))).isInstanceOf(ProcessingFailure.class);
            verifyNoInteractions(storage);
        }
    }

    @Test void expiredDeadlinePreventsAnyUpload() throws Exception {
        MediaWorkerPerformanceTests.writeOutput(output,2);
        var storage=mock(MediaProcessingStorage.class);
        assertThatThrownBy(()->new HlsOutputUploader(storage,4).upload("attempt/",output,Instant.now().minusSeconds(1))).isInstanceOf(ProcessingFailure.class);
        verifyNoInteractions(storage);
    }

    @Test void configurationRejectsUnboundedConcurrency() {
        var storage=mock(MediaProcessingStorage.class);
        for(int count:new int[]{0,9}) assertThatThrownBy(()->new HlsOutputUploader(storage,count)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test @EnabledIfEnvironmentVariable(named="MOVIE_MEDIA_BENCHMARK",matches="true")
    void controlledDelayBenchmark() throws Exception {
        MediaWorkerPerformanceTests.writeOutput(output,40);
        var storage=mock(MediaProcessingStorage.class);
        doAnswer(call->{ Thread.sleep(25); return null; }).when(storage).upload(anyString(),any(),anyString());
        for(int concurrency:new int[]{1,4}) {
            long start=System.nanoTime();
            new HlsOutputUploader(storage,concurrency).upload("benchmark/",output,Instant.now().plusSeconds(20));
            System.out.printf("HLS controlled-delay fixture: segments=40 playlists=3 delay_ms=25 concurrency=%d elapsed_ms=%d%n",concurrency,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start));
        }
    }
}
