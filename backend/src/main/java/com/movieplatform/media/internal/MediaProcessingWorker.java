package com.movieplatform.media.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Autowired;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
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
import java.time.Duration;
import java.util.concurrent.TimeUnit;
import java.util.Comparator;
import java.util.UUID;

@Component
@Profile("worker")
class MediaProcessingWorker {
    private static final Logger log=LoggerFactory.getLogger(MediaProcessingWorker.class);
    private final MediaProcessingStore store;
    private final MediaProcessingStorage storage;
    private final FfmpegTranscoder transcoder;
    private final HlsOutputUploader uploader;
    private final MeterRegistry metrics;
    private final Path base;
    private final MediaProcessingSettings settings;
    MediaProcessingWorker(MediaProcessingStore store,MediaProcessingStorage storage,FfmpegTranscoder transcoder,String workspace) {
        this(store,storage,transcoder,new HlsOutputUploader(storage,4),new SimpleMeterRegistry(),workspace);
    }
    MediaProcessingWorker(MediaProcessingStore store,MediaProcessingStorage storage,FfmpegTranscoder transcoder,HlsOutputUploader uploader,
                          MeterRegistry metrics,String workspace) {
        this(store,storage,transcoder,uploader,metrics,workspace,new MediaProcessingSettings(MediaProcessingSettings.DEFAULT_TIMEOUT));
    }
    @Autowired
    MediaProcessingWorker(MediaProcessingStore store,MediaProcessingStorage storage,FfmpegTranscoder transcoder,HlsOutputUploader uploader,
                          MeterRegistry metrics,@Value("${movie.media.workspace:/media-work}") String workspace,MediaProcessingSettings settings) {
        this.store=store; this.storage=storage; this.transcoder=transcoder; this.base=Path.of(workspace).toAbsolutePath().normalize();
        this.uploader=uploader; this.metrics=metrics; this.settings=settings;
    }
    @Scheduled(scheduler="mediaProcessingScheduler",fixedDelayString="${movie.media.processing-interval:5000}",initialDelayString="${movie.media.processing-interval:5000}")
    void sweep() {
        var next=store.claim();
        if(next.isEmpty()) return;
        var claim=next.get();
        long totalStart=System.nanoTime();
        recordStage("queue_wait",Math.max(0,Duration.between(claim.queuedAt(),Instant.now()).toNanos()));
        Path directory=base.resolve(claim.token().toString());
        Instant deadline=Instant.now().plus(settings.timeout());
        try {
            Files.createDirectories(base);
            Files.createDirectory(directory);
            Path input=directory.resolve("input.mp4"),output=Files.createDirectory(directory.resolve("output"));
            timed("download",()->storage.download(claim.key(),claim.etag(),claim.bytes(),input,deadline));
            timed("encode",()->transcoder.transcode(input,output,deadline));
            MediaProcessRunner.checkWorkspace(directory);
            long uploadStart=System.nanoTime();
            try { uploader.upload(claim.prefix(),output,deadline); }
            finally { recordStage("upload",System.nanoTime()-uploadStart); }
            ProcessingFailure.checkDeadline(deadline);
            if(!store.publish(claim)) store.fail(claim,true);
        } catch(RuntimeException | IOException failure) {
            store.fail(claim,!(failure instanceof ProcessingFailure classified) || classified.retryable());
            log.warn("Media processing attempt failed for asset {} ({}): {}",claim.assetId(),failure.getClass().getSimpleName(),
                    failure instanceof ProcessingFailure?failure.getMessage():"Media processing unavailable");
        } finally {
            recordStage("total",System.nanoTime()-totalStart);
            try { removeWorkspace(claim.token()); store.workspaceCleaned(claim.token()); }
            catch(RuntimeException | IOException failure) { log.warn("Media workspace cleanup will retry for asset {}",claim.assetId()); }
        }
    }
    private void timed(String stage,Runnable operation) {
        long start=System.nanoTime();
        try { operation.run(); }
        finally { recordStage(stage,System.nanoTime()-start); }
    }
    private void recordStage(String stage,long nanos) {
        Timer.builder("movie.media.processing.stage").tag("stage",stage).register(metrics).record(nanos,TimeUnit.NANOSECONDS);
        log.info("Media processing stage {} completed in {} ms",stage,TimeUnit.NANOSECONDS.toMillis(nanos));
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
