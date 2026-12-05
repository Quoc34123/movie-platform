package com.movieplatform.media.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class MediaProcessRunnerTests {
    @TempDir Path work;
    @org.junit.jupiter.api.AfterEach void removeClosedProcessLogs() throws Exception {
        // Allow bounded retry for transient Windows locks on an exited child's logs.
        for(String name:List.of("process.log","process.stderr.log")) {
            Instant deadline=Instant.now().plusSeconds(3);
            while(true) {
                try { java.nio.file.Files.deleteIfExists(work.resolve(name)); break; }
                catch(java.io.IOException locked) {
                    if(!Instant.now().isBefore(deadline)) throw locked;
                    Thread.sleep(50);
                }
            }
        }
    }
    @Test void killedSubprocessIsRetryable() {
        String java=Path.of(System.getProperty("java.home"),"bin",System.getProperty("os.name").startsWith("Windows")?"java.exe":"java").toString();
        assertThatThrownBy(()->new MediaProcessRunner().run(List.of(java,"-cp",System.getProperty("java.class.path"),ExitProcess.class.getName()),work,Instant.now().plusSeconds(10)))
                .isInstanceOfSatisfying(ProcessingFailure.class,failure->assertThat(failure.retryable()).isTrue());
    }
    @Test void outputFilesystemFailureIsRetryable() {
        var runner=mock(MediaProcessRunner.class);
        when(runner.run(anyList(),any(),any())).thenReturn("{\"format\":{\"duration\":\"2\"},\"streams\":[{\"codec_type\":\"video\",\"width\":256,\"height\":144,\"sample_aspect_ratio\":\"1:1\",\"side_data_list\":[]}]}");
        assertThatThrownBy(()->new FfmpegTranscoder("ffmpeg","ffprobe",runner).transcode(work.resolve("input.mp4"),work.resolve("missing/output"),Instant.now().plusSeconds(10)))
                .isInstanceOfSatisfying(ProcessingFailure.class,failure->assertThat(failure.retryable()).isTrue());
    }
    public static class ExitProcess { public static void main(String[] args) { System.exit(137); } }
}
