package com.movieplatform;

import com.movieplatform.shared.internal.config.RuntimeConfiguration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

import static org.assertj.core.api.Assertions.assertThat;

class RuntimeConfigurationTests {
    @Test
    void conflictingRuntimeProfilesAreRejected() {
        new ApplicationContextRunner()
                .withInitializer(context -> context.getEnvironment().setActiveProfiles("api", "worker"))
                .withUserConfiguration(RuntimeConfiguration.class)
                .run(context -> assertThat(context).hasFailed());
    }
}
