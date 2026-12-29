package com.movieplatform.media.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import static org.assertj.core.api.Assertions.*;

@EnabledIfEnvironmentVariable(named="MOVIE_FFMPEG_TESTS",matches="true")
class FfmpegTranscoderTests {
    @TempDir Path root;
    MediaProcessRunner runner=new MediaProcessRunner();
    @Test void sixtyFiveMinuteSilentSourceProducesCompletePlayableVod() throws Exception {
        Path input=root.resolve("long.mp4"),output=Files.createDirectory(root.resolve("output"));
        runner.run(List.of("ffmpeg","-v","error","-f","lavfi","-i","color=c=black:size=64x36:rate=1",
                "-t","3900","-c:v","libx264","-threads","1","-preset","ultrafast","-pix_fmt","yuv420p",input.toString()),
                root,Instant.now().plusSeconds(90));
        new FfmpegTranscoder("ffmpeg","ffprobe",runner).transcode(input,output,Instant.now().plusSeconds(180));
        String playlist=Files.readString(output.resolve("36/index.m3u8"));
        assertThat(playlist).contains("#EXT-X-ENDLIST");
        double seconds=playlist.lines().filter(line->line.startsWith("#EXTINF:"))
                .mapToDouble(line->Double.parseDouble(line.substring(8,line.indexOf(',')))).sum();
        assertThat(seconds).isCloseTo(3900,within(1.0));
        assertThat(output.resolve("36/segment00649.ts")).isNotEmptyFile();
        runner.run(List.of("ffmpeg","-v","error","-i",output.resolve("36/segment00649.ts").toString(),"-f","null","-"),
                root,Instant.now().plusSeconds(10));
    }
    @Test void fullHdInputProducesA1080Rendition() throws Exception {
        Path input=fixture(1920,1080,false),output=Files.createDirectory(root.resolve("output"));
        new FfmpegTranscoder("ffmpeg","ffprobe",runner).transcode(input,output,Instant.now().plusSeconds(90));
        assertThat(Files.readString(output.resolve("master.m3u8"))).contains("RESOLUTION=1920x1080","360/index.m3u8","720/index.m3u8","1080/index.m3u8");
        String probe=runner.run(List.of("ffprobe","-v","error","-show_entries","stream=height","-of","json",output.resolve("1080/segment00000.ts").toString()),root,Instant.now().plusSeconds(10));
        assertThat(probe).contains("\"height\": 1080");
    }
    @Test void createsAdaptiveVodWithAudioAndDecodableAlignedSegments() throws Exception {
        Path input=fixture(1280,720,true);
        Path output=Files.createDirectory(root.resolve("output"));
        new FfmpegTranscoder("ffmpeg","ffprobe",runner).transcode(input,output,Instant.now().plusSeconds(90));
        String master=Files.readString(output.resolve("master.m3u8"));
        assertThat(master).contains("360/index.m3u8","720/index.m3u8").doesNotContain("1080/");
        for(String height:List.of("360","720")) {
            String variant=Files.readString(output.resolve(height+"/index.m3u8"));
            assertThat(variant).contains("#EXT-X-ENDLIST","#EXT-X-PLAYLIST-TYPE:VOD","#EXTINF:");
            runner.run(List.of("ffmpeg","-v","error","-i",output.resolve(height+"/segment00000.ts").toString(),"-f","null","-"),root,Instant.now().plusSeconds(30));
            String probe=runner.run(List.of("ffprobe","-v","error","-show_entries","stream=codec_name,width,height","-of","json",output.resolve(height+"/segment00000.ts").toString()),root,Instant.now().plusSeconds(10));
            assertThat(probe).contains("h264","aac","\"height\": "+height);
        }
    }
    @Test void smallSilentInputIsNotUpscaled() throws Exception {
        Path input=fixture(256,144,false);
        Path output=Files.createDirectory(root.resolve("output"));
        new FfmpegTranscoder("ffmpeg","ffprobe",runner).transcode(input,output,Instant.now().plusSeconds(30));
        assertThat(Files.readString(output.resolve("master.m3u8"))).contains("RESOLUTION=256x144").doesNotContain("360/");
        String probe=runner.run(List.of("ffprobe","-v","error","-show_entries","stream=codec_type","-of","json",output.resolve("144/segment00000.ts").toString()),root,Instant.now().plusSeconds(10));
        assertThat(probe).contains("video").doesNotContain("audio");
    }
    @Test void corruptAndPlaylistInputsFailWithoutProducingMaster() throws Exception {
        Path input=root.resolve("input.mp4");
        Files.writeString(input,"#EXTM3U\nhttp://127.0.0.1:9/private\n");
        Path output=Files.createDirectory(root.resolve("output"));
        assertThatThrownBy(()->new FfmpegTranscoder("ffmpeg","ffprobe",runner).transcode(input,output,Instant.now().plusSeconds(10)))
                .isInstanceOfSatisfying(ProcessingFailure.class,f->assertThat(f.retryable()).isFalse());
        assertThat(output.resolve("master.m3u8")).doesNotExist();
    }
    @Test void deadlineKillsARealProcess() {
        long before=System.nanoTime();
        assertThatThrownBy(()->runner.run(List.of("ffmpeg","-v","error","-re","-f","lavfi","-i","testsrc=size=64x64:rate=1","-f","null","-"),root,Instant.now().plusMillis(500)))
                .isInstanceOf(ProcessingFailure.class);
        assertThat(java.time.Duration.ofNanos(System.nanoTime()-before)).isLessThan(java.time.Duration.ofSeconds(5));
    }
    @Test void rotationMetadataIsNormalizedBeforeSelectingRenditions() throws Exception {
        Path input=fixture(256,144,false),rotated=root.resolve("rotated.mp4");
        runner.run(List.of("ffmpeg","-v","error","-display_rotation","90","-i",input.toString(),"-c","copy",rotated.toString()),root,Instant.now().plusSeconds(10));
        String rotation=runner.run(List.of("ffprobe","-v","error","-show_entries","stream_side_data=rotation","-of","json",rotated.toString()),root,Instant.now().plusSeconds(10));
        assertThat(rotation).contains("rotation");
        Path output=Files.createDirectory(root.resolve("output"));
        new FfmpegTranscoder("ffmpeg","ffprobe",runner).transcode(rotated,output,Instant.now().plusSeconds(30));
        assertThat(Files.readString(output.resolve("master.m3u8"))).contains("RESOLUTION=144x256");
    }
    @Test void workspaceQuotaRejectsOversizedSparseFile() throws Exception {
        try(var file=new java.io.RandomAccessFile(root.resolve("too-large").toFile(),"rw")) { file.setLength(11L*1024*1024*1024+1); }
        assertThatThrownBy(()->MediaProcessRunner.checkWorkspace(root)).isInstanceOf(ProcessingFailure.class);
    }
    private Path fixture(int width,int height,boolean audio) throws Exception {
        Path input=root.resolve("input.mp4");
        var cmd=new java.util.ArrayList<>(List.of("ffmpeg","-v","error","-f","lavfi","-i","testsrc2=size="+width+"x"+height+":rate=30"));
        if(audio) cmd.addAll(List.of("-f","lavfi","-i","sine=frequency=440:sample_rate=48000"));
        cmd.addAll(List.of("-t","7","-c:v","libx264","-threads","1","-preset","ultrafast","-pix_fmt","yuv420p"));
        if(audio) cmd.addAll(List.of("-c:a","aac"));
        cmd.add(input.toString()); runner.run(cmd,root,Instant.now().plusSeconds(45)); return input;
    }
}
