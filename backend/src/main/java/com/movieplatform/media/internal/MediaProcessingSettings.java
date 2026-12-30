package com.movieplatform.media.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import java.time.Duration;

@Component
record MediaProcessingSettings(Duration timeout) {
    static final Duration DEFAULT_TIMEOUT=Duration.ofHours(6);

    MediaProcessingSettings(@Value("${movie.media.processing-timeout:PT6H}") Duration timeout) {
        if(timeout==null || timeout.compareTo(Duration.ofMinutes(1))<0 || timeout.compareTo(Duration.ofHours(24))>0)
            throw new IllegalArgumentException("Media processing timeout must be between 1 minute and 24 hours");
        this.timeout=timeout;
    }

    // A worker must finish or stop before another worker or cleanup can reclaim its output.
    Duration lease() { return timeout.plusMinutes(15); }
}
