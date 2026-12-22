package com.movieplatform.media.internal;

import com.movieplatform.TestcontainersConfiguration;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;

@SpringBootTest(properties={"movie.identity.jwt-secret=public-test-fixture-signing-key-not-for-production","movie.identity.cookie-secure=false"})
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
@Testcontainers
class MediaStorageIntegrationTests {
    @Container static GenericContainer<?> minio = new GenericContainer<>(DockerImageName.parse("pgsty/minio:RELEASE.2026-08-04T00-00-00Z"))
            .withEnv("MINIO_ROOT_USER", "mediafixture").withEnv("MINIO_ROOT_PASSWORD", "public-media-fixture-password")
            .withCommand("server", "/data").withExposedPorts(9000).waitingFor(Wait.forHttp("/minio/health/ready").forPort(9000));
    @Autowired MediaUploads uploads;
    @Autowired MediaObjectStore objects;
    @Autowired MediaProcessingStorage processingStorage;
    @Autowired JdbcTemplate jdbc;

    static String endpoint() { return "http://" + minio.getHost() + ":" + minio.getMappedPort(9000); }
    @DynamicPropertySource static void storage(DynamicPropertyRegistry properties) {
        properties.add("movie.media.endpoint", MediaStorageIntegrationTests::endpoint);
        properties.add("movie.media.upload-endpoint", MediaStorageIntegrationTests::endpoint);
        properties.add("movie.media.region", () -> "us-east-1");
        properties.add("movie.media.bucket", () -> "media-integration");
        properties.add("movie.media.access-key", () -> "mediafixture");
        properties.add("movie.media.secret-key", () -> "public-media-fixture-password");
    }
    @BeforeAll static void bucket() {
        try (var s3 = S3Client.builder().endpointOverride(URI.create(endpoint())).region(Region.US_EAST_1)
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("mediafixture", "public-media-fixture-password")))
                .forcePathStyle(true).httpClientBuilder(UrlConnectionHttpClient.builder()).build()) {
            s3.createBucket(request -> request.bucket("media-integration"));
        }
    }

    @Test void realStoragePipelineSurvivesOutageAndCleansOnlyAbandonedInput() throws Exception {
        UUID movie = UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,synopsis,published) VALUES (?,'Private storage fixture','',false)", movie);
        var grant = uploads.create(UUID.randomUUID(), new UploadInput(movie, 4L, "video/mp4"));
        put(grant);
        minio.getDockerClient().pauseContainerCmd(minio.getContainerId()).exec();
        try {
            assertThatThrownBy(() -> uploads.complete(grant.asset().id())).isInstanceOfSatisfying(MediaProblem.class,
                    error -> assertThat(error.status()).isEqualTo(503));
            assertThat(uploads.asset(grant.asset().id()).state()).isEqualTo("pending_upload");
        } finally { minio.getDockerClient().unpauseContainerCmd(minio.getContainerId()).exec(); }
        assertThat(uploads.complete(grant.asset().id()).state()).isEqualTo("uploaded");
        var abandoned = uploads.create(UUID.randomUUID(), new UploadInput(movie, 4L, "video/mp4"));
        put(abandoned);
        jdbc.update("UPDATE media_assets SET created_at=CURRENT_TIMESTAMP-INTERVAL '25 hours',expires_at=CURRENT_TIMESTAMP-INTERVAL '24 hours'");
        new MediaUploadCleanup(uploads, objects, processingStorage).sweep();
        assertThat(uploads.asset(abandoned.asset().id()).state()).isEqualTo("abandoned");
        assertThat(jdbc.queryForObject("SELECT cleanup_completed_at IS NOT NULL FROM media_assets WHERE id=?", Boolean.class, abandoned.asset().id())).isTrue();
        String retained = jdbc.queryForObject("SELECT object_key FROM media_assets WHERE id=?", String.class, grant.asset().id());
        assertThat(objects.head(retained).bytes()).isEqualTo(4);
        String deleted = jdbc.queryForObject("SELECT object_key FROM media_assets WHERE id=?", String.class, abandoned.asset().id());
        assertThatThrownBy(() -> objects.head(deleted)).isInstanceOfSatisfying(MediaProblem.class, error -> assertThat(error.status()).isEqualTo(409));
        // Simulate an upload that was admitted before expiry but commits after the first cleanup.
        put(abandoned);
        jdbc.update("UPDATE media_assets SET cleanup_retry_at=CURRENT_TIMESTAMP-INTERVAL '1 second' WHERE id=?", abandoned.asset().id());
        new MediaUploadCleanup(uploads, objects, processingStorage).sweep();
        assertThatThrownBy(() -> objects.head(deleted)).isInstanceOfSatisfying(MediaProblem.class, error -> assertThat(error.status()).isEqualTo(409));
    }

    @Test void multipartRoundTripResumesAndRejectsDifferentSource() throws Exception {
        UUID movie=UUID.randomUUID();
        jdbc.update("INSERT INTO catalog_movies(id,title,synopsis,published) VALUES (?,'Multipart fixture','',false)",movie);
        String fingerprint="a".repeat(64);
        long length=16L*1024*1024+17;
        var grant=uploads.createMultipart(UUID.randomUUID(),new MultipartInput(movie,length,"video/mp4","FULL","test.mp4",fingerprint));
        assertThat(grant.asset().uploadMode()).isEqualTo("MULTIPART");
        assertThat(grant.parts()).hasSize(2);
        assertThatThrownBy(()->uploads.refreshMultipart(grant.asset().id(),new MultipartFingerprint("b".repeat(64))))
                .isInstanceOfSatisfying(MediaProblem.class,e->assertThat(e.status()).isEqualTo(409));
        assertThatThrownBy(()->uploads.completeMultipart(grant.asset().id())).isInstanceOfSatisfying(MediaProblem.class,e->assertThat(e.status()).isEqualTo(409));
        putPart(grant.parts().getFirst(),new byte[16*1024*1024]);
        var refreshed=uploads.refreshMultipart(grant.asset().id(),new MultipartFingerprint(fingerprint));
        assertThat(refreshed.parts().getFirst().uploaded()).isTrue();
        assertThat(refreshed.parts().getFirst().uploadUrl()).isNull();
        putPart(refreshed.parts().getLast(),new byte[17]);
        assertThat(uploads.completeMultipart(grant.asset().id()).state()).isEqualTo("uploaded");
        assertThat(uploads.completeMultipart(grant.asset().id()).state()).isEqualTo("uploaded");
        assertThatThrownBy(()->uploads.refreshMultipart(grant.asset().id(),new MultipartFingerprint(fingerprint)))
                .isInstanceOfSatisfying(MediaProblem.class,e->assertThat(e.status()).isEqualTo(409));
    }
    private void putPart(MultipartPart part,byte[] bytes) throws Exception {
        var request=HttpRequest.newBuilder(URI.create(part.uploadUrl()));
        part.headers().forEach((name,value)-> { if(!name.equalsIgnoreCase("content-length")) request.header(name,value); });
        assertThat(HttpClient.newHttpClient().send(request.PUT(HttpRequest.BodyPublishers.ofByteArray(bytes)).build(),HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(200);
    }

    private void put(UploadGrant grant) throws Exception {
        var request = HttpRequest.newBuilder(URI.create(grant.uploadUrl()));
        grant.headers().forEach((name,value) -> { if (!name.equalsIgnoreCase("content-length")) request.header(name,value); });
        int status = HttpClient.newHttpClient().send(request.PUT(HttpRequest.BodyPublishers.ofByteArray(new byte[]{1,2,3,4})).build(), HttpResponse.BodyHandlers.discarding()).statusCode();
        assertThat(status).isEqualTo(200);
    }
}
