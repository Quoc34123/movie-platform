package com.movieplatform.media.internal;

import java.nio.file.Path;
import java.time.Instant;

interface MediaProcessingStorage {
    void download(String key,String etag,long bytes,Path target,Instant deadline);
    void upload(String key,Path source,String contentType);
    void deletePrefix(String prefix);
}

class ProcessingFailure extends RuntimeException {
    private final boolean retryable;
    ProcessingFailure(boolean retryable) { super("Media processing failed"); this.retryable=retryable; }
    boolean retryable() { return retryable; }
    static void checkDeadline(Instant deadline) {
        if(Thread.currentThread().isInterrupted() || !Instant.now().isBefore(deadline)) throw new ProcessingFailure(true);
    }
}

/** Process exits remain retryable; only probe-level evidence can classify invalid media. */
class ProcessExitFailure extends ProcessingFailure {
    private final boolean invalidMedia;
    ProcessExitFailure(boolean invalidMedia) { super(true); this.invalidMedia=invalidMedia; }
    boolean invalidMedia() { return invalidMedia; }
}
