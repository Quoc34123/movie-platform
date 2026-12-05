package com.movieplatform.media.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;

@Testcontainers
@EnabledIfEnvironmentVariable(named="MOVIE_HLS_E2E",matches="true")
class MediaHlsEndToEndTests {
    static final Network network=Network.newNetwork();
    @Container static PostgreSQLContainer<?> postgres=new PostgreSQLContainer<>(DockerImageName.parse("postgres:17-alpine"))
            .withNetwork(network).withNetworkAliases("postgres");
    @Container static GenericContainer<?> redis=new GenericContainer<>(DockerImageName.parse("redis:7-alpine"))
            .withNetwork(network).withNetworkAliases("redis").withExposedPorts(6379);
    @Container static GenericContainer<?> minio=new GenericContainer<>(DockerImageName.parse("pgsty/minio:RELEASE.2026-08-04T00-00-00Z"))
            .withNetwork(network).withNetworkAliases("minio").withExposedPorts(9000)
            .withEnv("MINIO_ROOT_USER","mediafixture").withEnv("MINIO_ROOT_PASSWORD","public-media-fixture-password")
            .withCommand("server","/data").waitingFor(Wait.forHttp("/minio/health/ready").forPort(9000));
    @AfterAll static void closeNetwork() { network.close(); }
    @Test void packagedNonRootWorkerProducesPrivateDecodableHlsAndPublishesReady() throws Exception {
        String endpoint="http://"+minio.getHost()+":"+minio.getMappedPort(9000);
        try(var s3=S3Client.builder().endpointOverride(URI.create(endpoint)).region(Region.US_EAST_1).forcePathStyle(true)
                .httpClientBuilder(UrlConnectionHttpClient.builder())
                .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create("mediafixture","public-media-fixture-password"))).build()) {
            s3.createBucket(request->request.bucket("media-e2e"));
            String image=System.getenv().getOrDefault("MOVIE_HLS_WORKER_IMAGE","movie-platform-worker:local");
            try(var worker=new GenericContainer<>(DockerImageName.parse(image)).withNetwork(network)
                    .withEnv("SPRING_PROFILES_ACTIVE","worker")
                    .withEnv("SPRING_DATASOURCE_URL","jdbc:postgresql://postgres:5432/"+postgres.getDatabaseName())
                    .withEnv("SPRING_DATASOURCE_USERNAME",postgres.getUsername()).withEnv("SPRING_DATASOURCE_PASSWORD",postgres.getPassword())
                    .withEnv("SPRING_DATA_REDIS_HOST","redis")
                    .withEnv("MOVIE_JWT_SECRET","public-test-fixture-signing-key-not-for-production")
                    .withEnv("MOVIE_EMAIL_TOKEN_KEY","AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
                    .withEnv("MOVIE_MEDIA_ENDPOINT","http://minio:9000").withEnv("MOVIE_MEDIA_UPLOAD_ENDPOINT","http://minio:9000")
                    .withEnv("MOVIE_MEDIA_REGION","us-east-1").withEnv("MOVIE_MEDIA_BUCKET","media-e2e")
                    .withEnv("MOVIE_MEDIA_ACCESS_KEY","mediafixture").withEnv("MOVIE_MEDIA_SECRET_KEY","public-media-fixture-password")
                    .withEnv("JAVA_TOOL_OPTIONS","-XX:MaxRAMPercentage=40")
                    .withTmpFs(Map.of("/media-work","rw,size=64m,mode=1777","/tmp","rw,size=64m,mode=1777"))
                    .withCreateContainerCmdModifier(cmd->cmd.getHostConfig().withReadonlyRootfs(true).withMemory(1536L*1024*1024).withNanoCPUs(2000000000L))
                    .waitingFor(Wait.forLogMessage(".*Started BackendApplication.*",1).withStartupTimeout(Duration.ofMinutes(2)))) {
                worker.start();
                assertThat(worker.execInContainer("id","-u").getStdout().trim()).isNotEqualTo("0");
                var generated=worker.execInContainer("ffmpeg","-v","error","-f","lavfi","-i","testsrc2=size=320x180:rate=30","-t","2","-c:v","libx264","-threads","1","/media-work/fixture.mp4");
                assertThat(generated.getExitCode()).withFailMessage(generated.getStderr()).isZero();
                // Docker archive-copy cannot read tmpfs; transfer this small synthetic fixture through exec.
                var encoded=worker.execInContainer("base64","-w","0","/media-work/fixture.mp4");
                assertThat(encoded.getExitCode()).withFailMessage(encoded.getStderr()).isZero();
                byte[] input=java.util.Base64.getDecoder().decode(encoded.getStdout());
                UUID asset=UUID.randomUUID(); String key="originals/"+asset+".mp4";
                s3.putObject(request->request.bucket("media-e2e").key(key).contentType("video/mp4").ifNoneMatch("*"),RequestBody.fromBytes(input));
                String etag=s3.headObject(request->request.bucket("media-e2e").key(key)).eTag();
                var jdbc=new JdbcTemplate(new DriverManagerDataSource(postgres.getJdbcUrl(),postgres.getUsername(),postgres.getPassword()));
                jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,verified_etag,uploaded_at) VALUES (?,?,?,'uploaded',?,'video/mp4',?,?,CURRENT_TIMESTAMP)",asset,UUID.randomUUID(),UUID.randomUUID(),input.length,key,etag);
                String state="uploaded";
                for(int i=0;i<120 && !state.equals("ready") && !state.equals("failed");i++) {
                    Thread.sleep(500);
                    state=jdbc.queryForObject("SELECT state FROM media_assets WHERE id=?",String.class,asset);
                }
                assertThat(state).withFailMessage(worker.getLogs()).isEqualTo("ready");
                assertThat(jdbc.queryForObject("SELECT playable FROM media_assets WHERE id=?",Boolean.class,asset)).isTrue();
                String masterKey=jdbc.queryForObject("SELECT manifest_key FROM media_assets WHERE id=?",String.class,asset);
                assertThat(s3.getObjectAsBytes(request->request.bucket("media-e2e").key(masterKey)).asUtf8String()).contains("180/index.m3u8");
                String prefix=masterKey.substring(0,masterKey.lastIndexOf('/')+1);
                assertThat(s3.getObjectAsBytes(request->request.bucket("media-e2e").key(prefix+"180/index.m3u8")).asUtf8String()).contains("#EXT-X-ENDLIST");
                byte[] segment=s3.getObjectAsBytes(request->request.bucket("media-e2e").key(prefix+"180/segment00000.ts")).asByteArray();
                String encodedSegment=java.util.Base64.getEncoder().encodeToString(segment);
                var writeCommand=new java.util.ArrayList<>(java.util.List.of("sh","-c","printf '%s' \"$@\" | base64 -d > /media-work/segment.ts","fixture"));
                for(int offset=0;offset<encodedSegment.length();offset+=16000) writeCommand.add(encodedSegment.substring(offset,Math.min(offset+16000,encodedSegment.length())));
                var written=worker.execInContainer(writeCommand.toArray(String[]::new));
                assertThat(written.getExitCode()).withFailMessage(written.getStderr()).isZero();
                var decoded=worker.execInContainer("ffmpeg","-v","error","-xerror","-i","/media-work/segment.ts","-f","null","-");
                assertThat(decoded.getExitCode()).withFailMessage(decoded.getStderr()).isZero();
                assertThat(HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create(endpoint+"/media-e2e/"+masterKey)).GET().build(),HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(403);
            }
        }
    }
}
