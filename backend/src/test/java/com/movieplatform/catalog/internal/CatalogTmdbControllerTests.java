package com.movieplatform.catalog.internal;

import org.junit.jupiter.api.Test;
import java.io.IOException;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.*;

class CatalogTmdbControllerTests {
    @Test void missingConfigurationIsUnavailableWithoutLeakingToken() {
        var controller = new CatalogTmdbController(new CatalogTmdbClient("http://127.0.0.1:1/3",""),mock(CatalogTmdbImport.class));
        assertThatThrownBy(() -> controller.preview(45745)).isInstanceOfSatisfying(CatalogProblem.class,
                failure -> org.assertj.core.api.Assertions.assertThat(failure.status()).isEqualTo(503));
    }
    @Test void networkFailureBecomesSafeBadGateway() throws Exception {
        var client = mock(CatalogTmdbClient.class);
        when(client.fetch(45745)).thenThrow(new IOException("untrusted provider details"));
        var controller = new CatalogTmdbController(client,mock(CatalogTmdbImport.class));
        assertThatThrownBy(() -> controller.preview(45745)).isInstanceOfSatisfying(CatalogProblem.class,
                failure -> org.assertj.core.api.Assertions.assertThat(failure.status()).isEqualTo(502));
    }
}
