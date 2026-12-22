package com.movieplatform.media.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

@Component
@Profile("worker")
class FfmpegTranscoder {
    private final String ffmpeg,ffprobe;
    private final MediaProcessRunner runner;
    private final int codecThreads;
    FfmpegTranscoder(String ffmpeg,String ffprobe,MediaProcessRunner runner) { this(ffmpeg,ffprobe,runner,2); }
    @Autowired
    FfmpegTranscoder(@Value("${movie.media.ffmpeg:ffmpeg}") String ffmpeg,@Value("${movie.media.ffprobe:ffprobe}") String ffprobe,MediaProcessRunner runner,
                     @Value("${movie.media.codec-threads:2}") int codecThreads) {
        if(codecThreads<1 || codecThreads>8) throw new IllegalArgumentException("Codec threads must be between 1 and 8");
        this.ffmpeg=ffmpeg; this.ffprobe=ffprobe; this.runner=runner; this.codecThreads=codecThreads;
    }
    void transcode(Path input,Path output,Instant deadline) {
        try {
            String probeResult;
            try { probeResult=runner.run(List.of(ffprobe,"-v","error","-protocol_whitelist","file","-format_whitelist","mov",
                    "-f","mov","-enable_drefs","0","-show_entries","format=duration:stream=codec_type,width,height,sample_aspect_ratio:stream_side_data=rotation","-of","json",input.toString()),
                    input.getParent(),earlier(deadline,Instant.now().plusSeconds(10))); }
            catch(ProcessExitFailure failure) { if(failure.invalidMedia()) throw new ProcessingFailure(false); throw failure; }
            var probe=JsonMapper.builder().build().readTree(probeResult);
            double duration=probe.path("format").path("duration").asDouble(0);
            int width=0,height=0,rotation=0; boolean audio=false;
            double sar=1;
            for(var stream:probe.path("streams")) {
                if("video".equals(stream.path("codec_type").asString()) && width==0) {
                    width=stream.path("width").asInt(); height=stream.path("height").asInt();
                    String ratio=stream.path("sample_aspect_ratio").asString("1:1");
                    if(ratio.matches("[1-9][0-9]*:[1-9][0-9]*")) {
                        var parts=ratio.split(":"); sar=Double.parseDouble(parts[0])/Double.parseDouble(parts[1]);
                    }
                    for(var data:stream.path("side_data_list")) rotation=Math.floorMod(data.path("rotation").asInt(0),360);
                }
                if("audio".equals(stream.path("codec_type").asString())) audio=true;
            }
            if(!Double.isFinite(duration) || duration<=0 || duration>7200 || width<2 || height<2 || width>3840 || height>3840 || (long)width*height>3840L*2160) throw new ProcessingFailure(false);
            double aspect=(double)width*sar/height;
            if(rotation%90!=0 || !Double.isFinite(aspect) || aspect<0.1 || aspect>10) throw new ProcessingFailure(false);
            if(rotation==90 || rotation==270) { int swapped=width; width=height; height=swapped; aspect=1/aspect; }
            var heights=new ArrayList<Integer>();
            for(int rendition:List.of(360,720,1080)) if(rendition<=height) heights.add(rendition);
            if(heights.isEmpty()) heights.add(height/2*2);
            checkPredictedOutput(duration,heights.size());
            var master=new StringBuilder("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-INDEPENDENT-SEGMENTS\n");
            for(int target:heights) {
                Path variant=Files.createDirectory(output.resolve(Integer.toString(target)));
                // Even dimensions and bounded width preserve aspect ratio without upscaling.
                int outWidth=Math.max(2,((int)Math.floor(aspect*target))/2*2);
                if(outWidth>3840) throw new ProcessingFailure(false);
                int bitrate=target<=360?800:target<=720?2800:5000;
                var cmd=new ArrayList<>(List.of(ffmpeg,"-nostdin","-v","error","-max_alloc","134217728","-filter_threads","1",
                        "-protocol_whitelist","file","-format_whitelist","mov","-f","mov","-enable_drefs","0","-threads",Integer.toString(codecThreads),"-i",input.toString(),
                        "-map","0:v:0"));
                if(audio) cmd.addAll(List.of("-map","0:a:0"));
                cmd.addAll(List.of("-sn","-dn","-map_metadata","-1","-vf","scale="+outWidth+":"+target+",setsar=1","-r","30",
                        "-c:v","libx264","-threads",Integer.toString(codecThreads),"-preset","veryfast","-pix_fmt","yuv420p","-b:v",bitrate+"k","-maxrate",bitrate+"k","-bufsize",(bitrate*2)+"k",
                        "-g","180","-keyint_min","180","-sc_threshold","0","-flags","+cgop"));
                if(audio) cmd.addAll(List.of("-c:a","aac","-b:a","128k","-ac","2","-ar","48000"));
                cmd.addAll(List.of("-f","hls","-hls_time","6","-hls_list_size","0","-hls_playlist_type","vod","-hls_flags","independent_segments",
                        "-hls_segment_filename",variant.resolve("segment%05d.ts").toString(),variant.resolve("index.m3u8").toString()));
                runner.run(cmd,input.getParent(),deadline);
                String playlist=Files.readString(variant.resolve("index.m3u8"));
                if(!playlist.contains("#EXT-X-ENDLIST") || !playlist.contains("#EXTINF:")) throw new ProcessingFailure(false);
                for(String line:playlist.lines().filter(line->!line.isBlank() && !line.startsWith("#")).toList()) {
                    if(!line.matches("segment[0-9]{5}\\.ts") || !Files.isRegularFile(variant.resolve(line)) || Files.size(variant.resolve(line))==0) throw new ProcessingFailure(false);
                }
                master.append(String.format(Locale.ROOT,"#EXT-X-STREAM-INF:BANDWIDTH=%d,RESOLUTION=%dx%d\n%d/index.m3u8\n",(bitrate+128)*1100,outWidth,target,target));
            }
            Files.writeString(output.resolve("master.m3u8"),master);
        } catch(ProcessingFailure failure) { throw failure; }
        catch(IOException unavailable) { throw new ProcessingFailure(true); }
        catch(Exception invalid) { throw new ProcessingFailure(false); }
    }
    static void checkPredictedOutput(double duration,int renditions) {
        // One segment per six seconds, one variant playlist each, plus the master.
        if(!Double.isFinite(duration) || duration<=0 || renditions<1 ||
                1+renditions*(Math.ceil(duration/6)+1)>HlsOutputUploader.OUTPUT_FILES) throw new ProcessingFailure(false);
    }
    private static Instant earlier(Instant first,Instant second) { return first.isBefore(second)?first:second; }
}
