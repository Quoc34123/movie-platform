package com.movieplatform;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

import static org.assertj.core.api.Assertions.assertThat;

class ArchitectureTests {

    @Test
    void allBusinessModulesArePresentAndTheirBoundariesAreRespected() {
        var modules = ApplicationModules.of(BackendApplication.class);
        for (String name : new String[]{"identity", "billing", "catalog", "search", "media", "playback", "activity"}) {
            assertThat(modules.getModuleByName(name)).as("business module %s", name).isPresent();
        }
        modules.verify();
    }
}
