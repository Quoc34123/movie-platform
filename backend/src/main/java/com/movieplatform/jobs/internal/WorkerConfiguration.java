package com.movieplatform.jobs.internal;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;

import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;

@Configuration(proxyBeanMethods = false)
@Profile("worker")
@EnableScheduling
@EnableConfigurationProperties(JobSettings.class)
class WorkerConfiguration {
    @Bean
    ThreadPoolTaskScheduler taskScheduler() {
        var scheduler = new ThreadPoolTaskScheduler();
        scheduler.setPoolSize(1);
        scheduler.setThreadNamePrefix("job-poll-");
        return scheduler;
    }

    @Bean(destroyMethod = "shutdownNow")
    ScheduledExecutorService jobHeartbeatExecutor() {
        return Executors.newSingleThreadScheduledExecutor(Thread.ofPlatform().name("job-heartbeat").factory());
    }
}
