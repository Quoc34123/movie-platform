package com.movieplatform.media.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.BeforeAll;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;

import static org.assertj.core.api.Assertions.*;

@Testcontainers
class MediaS3ObjectStoreTests {
    @Container static GenericContainer<?> minio = new GenericContainer<>(DockerImageName.parse("pgsty/minio:RELEASE.2026-08-04T00-00-00Z"))
            .withEnv("MINIO_ROOT_USER", "mediafixture").withEnv("MINIO_ROOT_PASSWORD", "public-media-fixture-password")
            .withCommand("server", "/data").withExposedPorts(9000)
            .waitingFor(org.testcontainers.containers.wait.strategy.Wait.forHttp("/minio/health/ready").forPort(9000));
    static String endpoint;
    @Test void deliveryReadsPrivateObjectsWithStrictBoundsAndSafeFailures() {
        String prefix="hls/"+UUID.randomUUID()+"/"+UUID.randomUUID()+"/";
        try(var s3=S3Client.builder().endpointOverride(URI.create(endpoint)).region(Region.US_EAST_1).forcePathStyle(true)
                .httpClientBuilder(UrlConnectionHttpClient.builder())
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("mediafixture","public-media-fixture-password"))).build();
            var store=store()) {
            s3.putObject(r->r.bucket(bucket).key(prefix+"master.m3u8"),software.amazon.awssdk.core.sync.RequestBody.fromString("#EXTM3U\n"));
            assertThat(store.read(prefix+"master.m3u8")).isEqualTo("#EXTM3U\n".getBytes(java.nio.charset.StandardCharsets.UTF_8));
            s3.putObject(r->r.bucket(bucket).key(prefix+"720/segment00000.ts"),software.amazon.awssdk.core.sync.RequestBody.fromBytes(new byte[]{1,2,3}));
            assertThat(store.read(prefix+"720/segment00000.ts")).containsExactly(1,2,3);
            s3.putObject(r->r.bucket(bucket).key(prefix+"720/index.m3u8"),software.amazon.awssdk.core.sync.RequestBody.fromBytes(new byte[262145]));
            assertProblem(503,()->store.read(prefix+"720/index.m3u8"));
            assertProblem(404,()->store.read(prefix+"720/segment00001.ts"));
            assertProblem(403,()->store.read("originals/"+UUID.randomUUID()+".mp4"));
            assertProblem(403,()->store.read(prefix+"../master.m3u8"));
        }
    }
    static String bucket = "media-upload-fixture";
    @org.junit.jupiter.api.io.TempDir java.nio.file.Path work;
    HttpClient http = HttpClient.newHttpClient();

    @Test void processingTransfersFenceSourceAndCleanupOnlyOneAttempt() throws Exception {
        try(var store=store()) {
            var source=work.resolve("input.mp4"); java.nio.file.Files.write(source,new byte[]{1,2,3,4});
            String prefix="hls/"+UUID.randomUUID()+"/"+UUID.randomUUID()+"/";
            String retained="hls/"+UUID.randomUUID()+"/"+UUID.randomUUID()+"/master.m3u8";
            String assetPrefix="hls/"+UUID.randomUUID()+"/";
            String assetOutput=assetPrefix+UUID.randomUUID()+"/master.m3u8";
            store.upload(prefix+"segment00000.ts",source,"video/mp2t");
            store.upload(retained,source,"application/vnd.apple.mpegurl");
            store.upload(assetOutput,source,"application/vnd.apple.mpegurl");
            String key="originals/"+UUID.randomUUID()+".mp4";
            var signed=store.grant(key,4,"video/mp4",Duration.ofMinutes(10));
            assertThat(put(signed,new byte[]{1,2,3,4},false)).isEqualTo(200);
            var download=work.resolve("copy.mp4");
            store.download(key,store.head(key).etag(),4,download,java.time.Instant.now().plusSeconds(20));
            assertThat(java.nio.file.Files.readAllBytes(download)).containsExactly(1,2,3,4);
            assertThatThrownBy(()->store.download(key,"wrong-etag",4,work.resolve("wrong.mp4"),java.time.Instant.now().plusSeconds(20))).isInstanceOf(ProcessingFailure.class);
            assertThatThrownBy(()->store.download(key,store.head(key).etag(),3,work.resolve("short.mp4"),java.time.Instant.now().plusSeconds(20))).isInstanceOf(ProcessingFailure.class);
            store.deletePrefix(prefix); store.deletePrefix(prefix);
            assertProblem(409,()->store.head(prefix+"segment00000.ts"));
            assertThat(store.head(retained).bytes()).isEqualTo(4);
            store.deletePrefix(assetPrefix);
            assertProblem(409,()->store.head(assetOutput));
            assertThatThrownBy(()->store.deletePrefix("hls/")).isInstanceOf(ProcessingFailure.class);
        }
    }

    @BeforeAll static void bucket() {
        endpoint = "http://" + minio.getHost() + ":" + minio.getMappedPort(9000);
        try (var s3 = S3Client.builder().endpointOverride(URI.create(endpoint)).region(Region.US_EAST_1)
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("mediafixture", "public-media-fixture-password")))
                .forcePathStyle(true).httpClientBuilder(UrlConnectionHttpClient.builder()).build()) {
            s3.createBucket(request -> request.bucket(bucket));
        }
    }

    @Test void signedCreateOnlyPutVerifiesHeadDeniesReplayAndNeverGrantsRead() throws Exception {
        try (var store = store()) {
            String key = "originals/" + UUID.randomUUID() + ".mp4";
            var grant = store.grant(key, 4, "video/mp4", Duration.ofMinutes(10));
            assertThat(grant.headers()).containsEntry("content-type", "video/mp4").containsEntry("if-none-match", "*")
                    .containsEntry("content-length", "4");
            assertThat(put(grant, new byte[]{1,2,3,4}, false)).isEqualTo(200);
            assertThat(store.head(key).bytes()).isEqualTo(4);
            assertThat(store.head(key).contentType()).isEqualTo("video/mp4");
            assertThat(store.head(key).etag()).isNotBlank();
            assertThat(put(grant, new byte[]{4,3,2,1}, false)).isEqualTo(412);
            var unsigned = URI.create(grant.url().split("\\?")[0]);
            assertThat(http.send(HttpRequest.newBuilder(unsigned).GET().build(), HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(403);
            assertThat(http.send(HttpRequest.newBuilder(URI.create(grant.url())).DELETE().build(), HttpResponse.BodyHandlers.discarding()).statusCode()).isBetween(400, 499);
            store.delete(key); store.delete(key);
            assertProblem(409, () -> store.head(key));
        }
    }

    @Test void tamperedSizeTypeAndExpiredCapabilitiesCannotWrite() throws Exception {
        try (var store = store()) {
            var grant = store.grant("originals/" + UUID.randomUUID() + ".mp4", 4, "video/mp4", Duration.ofMinutes(10));
            assertThat(put(grant, new byte[]{1,2,3}, false)).isBetween(400, 499);
            assertThat(put(grant, new byte[]{1,2,3,4}, true)).isBetween(400, 499);
            var shortGrant = store.grant("originals/" + UUID.randomUUID() + ".mp4", 4, "video/mp4", Duration.ofSeconds(1));
            Thread.sleep(2100);
            assertThat(put(shortGrant, new byte[]{1,2,3,4}, false)).isBetween(400, 499);
        }
    }

    @Test void absentConfigurationIsSafeAndDoesNotUseAmbientCredentials() {
        try (var store = new MediaS3ObjectStore("", "", "auto", bucket, "", "")) {
            assertProblem(503, () -> store.grant("key", 4, "video/mp4", Duration.ofMinutes(10)));
            assertProblem(503, () -> store.head("key"));
        }
    }

    private MediaS3ObjectStore store() { return new MediaS3ObjectStore(endpoint, endpoint, "us-east-1", bucket, "mediafixture", "public-media-fixture-password"); }
    private int put(SignedUpload grant, byte[] body, boolean tamperType) throws Exception {
        var request = HttpRequest.newBuilder(URI.create(grant.url())).timeout(Duration.ofSeconds(10));
        grant.headers().forEach((name, value) -> {
            if (!name.equalsIgnoreCase("content-length") && !name.equalsIgnoreCase("host"))
                request.header(name, tamperType && name.equalsIgnoreCase("content-type") ? "text/html" : value);
        });
        return http.send(request.PUT(HttpRequest.BodyPublishers.ofByteArray(body)).build(), HttpResponse.BodyHandlers.discarding()).statusCode();
    }
    private void assertProblem(int status, Runnable action) {
        assertThatThrownBy(action::run).isInstanceOfSatisfying(MediaProblem.class, problem -> assertThat(problem.status()).isEqualTo(status));
    }
}
