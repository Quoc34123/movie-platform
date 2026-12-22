package com.movieplatform.media.internal;

import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

@Component
@Profile("worker")
class MediaUploadCleanup {
    private static final Logger log = LoggerFactory.getLogger(MediaUploadCleanup.class);
    private final MediaUploads uploads;
    private final MediaObjectStore objects;
    private final MediaProcessingStorage processingStorage;
    MediaUploadCleanup(MediaUploads uploads, MediaObjectStore objects, MediaProcessingStorage processingStorage) {
        this.uploads = uploads; this.objects = objects; this.processingStorage = processingStorage;
    }

    @Scheduled(scheduler = "mediaUploadCleanupScheduler", fixedDelayString = "${movie.media.cleanup-interval:60000}", initialDelayString = "${movie.media.cleanup-interval:60000}")
    void sweep() {
        for (var upload : uploads.claimCleanup()) {
            try {
                if(upload.uploadId()!=null) objects.abortMultipart(upload.objectKey(),upload.uploadId());
                objects.delete(upload.objectKey());
                if(upload.deletion()) processingStorage.deletePrefix("hls/"+upload.id()+"/");
                uploads.cleaned(upload);
            } catch (RuntimeException failure) {
                log.warn("Media cleanup will retry asset {} ({})", upload.id(), failure.getClass().getSimpleName());
            }
        }
    }
}
