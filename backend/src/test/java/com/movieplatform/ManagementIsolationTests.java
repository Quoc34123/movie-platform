package com.movieplatform;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.micrometer.metrics.test.autoconfigure.AutoConfigureMetrics;
import org.springframework.boot.test.web.server.LocalManagementPort;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "management.server.port=0")
@Import(TestcontainersConfiguration.class)
@AutoConfigureMetrics
@ActiveProfiles({"local", "api"})
@DirtiesContext
class ManagementIsolationTests {
    @LocalServerPort int applicationPort;
    @LocalManagementPort int managementPort;
    private final HttpClient client = HttpClient.newHttpClient();

    @Test
    void healthAndPrometheusArePrivateToTheManagementListener() throws Exception {
        assertThat(managementPort).isNotEqualTo(applicationPort);
        var readiness = get(managementPort, "/actuator/health/readiness");
        assertThat(readiness.statusCode()).isEqualTo(200);
        assertThat(readiness.body()).contains("UP");
        var metrics = get(managementPort, "/actuator/prometheus");
        assertThat(metrics.statusCode()).isEqualTo(200);
        assertThat(metrics.body()).contains("jvm_memory_used_bytes", "application_ready_time_seconds");
        assertThat(get(applicationPort, "/actuator/prometheus").statusCode()).isEqualTo(401);
        assertThat(get(applicationPort, "/actuator/health").statusCode()).isEqualTo(401);
        assertThat(get(applicationPort, "/api/v1/health").statusCode()).isEqualTo(200);
        assertThat(get(managementPort, "/api/v1/health").statusCode()).isNotEqualTo(200);
    }

    private HttpResponse<String> get(int port, String path) throws Exception {
        return client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)).GET().build(),
                HttpResponse.BodyHandlers.ofString());
    }
}
