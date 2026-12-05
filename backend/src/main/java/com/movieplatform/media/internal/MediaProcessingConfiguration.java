package com.movieplatform.media.internal;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

@Configuration(proxyBeanMethods=false)
@Profile("worker")
class MediaProcessingConfiguration {
    @Bean ThreadPoolTaskScheduler mediaProcessingScheduler() { return scheduler("media-processing-"); }
    @Bean ThreadPoolTaskScheduler mediaProcessingCleanupScheduler() { return scheduler("media-output-cleanup-"); }
    private static ThreadPoolTaskScheduler scheduler(String name) {
        var scheduler=new ThreadPoolTaskScheduler(); scheduler.setPoolSize(1); scheduler.setThreadNamePrefix(name); return scheduler;
    }
}
