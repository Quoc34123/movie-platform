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
    ProcessingFailure(boolean retryable) { this(retryable,"Media processing failed"); }
    ProcessingFailure(boolean retryable,String reason) { super(reason); this.retryable=retryable; }
    boolean retryable() { return retryable; }
    static void checkDeadline(Instant deadline) {
        if(Thread.currentThread().isInterrupted()) throw new ProcessingFailure(true,"Media processing interrupted");
        if(!Instant.now().isBefore(deadline)) throw new ProcessingFailure(true,"Media processing deadline exceeded");
    }
}

/** Process exits remain retryable; only probe-level evidence can classify invalid media. */
class ProcessExitFailure extends ProcessingFailure {
    private final boolean invalidMedia;
    ProcessExitFailure(boolean invalidMedia) { super(true); this.invalidMedia=invalidMedia; }
    boolean invalidMedia() { return invalidMedia; }
}
