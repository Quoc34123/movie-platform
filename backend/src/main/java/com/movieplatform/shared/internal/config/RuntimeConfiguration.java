package com.movieplatform.shared.internal.config;

import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;

@Configuration(proxyBeanMethods = false)
public class RuntimeConfiguration {
    public RuntimeConfiguration(Environment environment) {
        if (environment.acceptsProfiles(Profiles.of("api & worker"))) {
            throw new IllegalStateException("Activate either api or worker, never both");
        }
    }
}
