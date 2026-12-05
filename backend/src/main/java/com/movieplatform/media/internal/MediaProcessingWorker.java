package com.movieplatform.media.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.time.Instant;
import java.util.Comparator;
import java.util.UUID;

@Component
@Profile("worker")
class MediaProcessingWorker {
    private static final Logger log=LoggerFactory.getLogger(MediaProcessingWorker.class);
    private final MediaProcessingStore store;
    private final MediaProcessingStorage storage;
    private final FfmpegTranscoder transcoder;
    private final Path base;
    MediaProcessingWorker(MediaProcessingStore store,MediaProcessingStorage storage,FfmpegTranscoder transcoder,
                          @Value("${movie.media.workspace:/media-work}") String workspace) {
        this.store=store; this.storage=storage; this.transcoder=transcoder; this.base=Path.of(workspace).toAbsolutePath().normalize();
    }
    @Scheduled(scheduler="mediaProcessingScheduler",fixedDelayString="${movie.media.processing-interval:5000}",initialDelayString="${movie.media.processing-interval:5000}")
    void sweep() {
        var next=store.claim();
        if(next.isEmpty()) return;
        var claim=next.get();
        Path directory=base.resolve(claim.token().toString());
        Instant deadline=Instant.now().plusSeconds(1800);
        try {
            Files.createDirectories(base);
            Files.createDirectory(directory);
            Path input=directory.resolve("input.mp4"),output=Files.createDirectory(directory.resolve("output"));
            storage.download(claim.key(),claim.etag(),claim.bytes(),input,deadline);
            transcoder.transcode(input,output,Instant.now().plusSeconds(1200).isBefore(deadline)?Instant.now().plusSeconds(1200):deadline);
            MediaProcessRunner.checkWorkspace(directory);
            try(var paths=Files.walk(output)) {
                var files=paths.filter(path->Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS)).sorted(Comparator.comparing(path->path.equals(output.resolve("master.m3u8"))?1:0)).toList();
                long bytes=0;
                if(files.isEmpty() || files.size()>2048 || !files.contains(output.resolve("master.m3u8"))) throw new ProcessingFailure(false);
                for(Path file:files) {
                    bytes+=Files.size(file);
                    if(bytes>4L*1024*1024*1024 || Files.size(file)==0) throw new ProcessingFailure(false);
                }
                for(Path file:files) {
                    ProcessingFailure.checkDeadline(deadline);
                    String relative=output.relativize(file).toString().replace('\\','/');
                    storage.upload(claim.prefix()+relative,file,relative.endsWith(".m3u8")?"application/vnd.apple.mpegurl":"video/mp2t");
                }
            }
            ProcessingFailure.checkDeadline(deadline);
            if(!store.publish(claim)) store.fail(claim,true);
        } catch(RuntimeException | IOException failure) {
            store.fail(claim,!(failure instanceof ProcessingFailure classified) || classified.retryable());
            log.warn("Media processing attempt failed for asset {} ({})",claim.assetId(),failure.getClass().getSimpleName());
        } finally {
            try { removeWorkspace(claim.token()); store.workspaceCleaned(claim.token()); }
            catch(RuntimeException | IOException failure) { log.warn("Media workspace cleanup will retry for asset {}",claim.assetId()); }
        }
    }
    @Scheduled(scheduler="mediaProcessingCleanupScheduler",fixedDelayString="${movie.media.processing-cleanup-interval:60000}",initialDelayString="${movie.media.processing-cleanup-interval:60000}")
    void cleanup() {
        for(UUID token:store.claimPublishedWorkspaces()) {
            try { removeWorkspace(token); store.workspaceCleaned(token); }
            catch(RuntimeException | IOException failure) { log.warn("Published Media workspace cleanup will retry ({})",failure.getClass().getSimpleName()); }
        }
        for(var garbage:store.claimGarbage()) {
            try {
                storage.deletePrefix(garbage.prefix());
                removeWorkspace(garbage.token());
                store.cleaned(garbage.token());
            } catch(RuntimeException | IOException failure) { log.warn("Media output cleanup will retry for asset {} ({})",garbage.assetId(),failure.getClass().getSimpleName()); }
        }
    }
    private void removeWorkspace(UUID token) throws IOException {
        Path directory=base.resolve(token.toString()).normalize();
        if(!directory.getParent().equals(base)) throw new IOException("Invalid workspace");
        if(!Files.exists(directory,LinkOption.NOFOLLOW_LINKS)) return;
        try(var files=Files.walk(directory)) {
            for(Path file:files.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(file);
        }
    }
}
