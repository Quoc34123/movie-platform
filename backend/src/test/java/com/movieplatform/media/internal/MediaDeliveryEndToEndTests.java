package com.movieplatform.media.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;
import org.testcontainers.utility.MountableFile;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import tools.jackson.databind.json.JsonMapper;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

@Testcontainers
@EnabledIfEnvironmentVariable(named="MOVIE_DELIVERY_E2E",matches="true")
class MediaDeliveryEndToEndTests {
    static final String NGINX="nginx/nginx-unprivileged:1.30.8-alpine3.24";
    static final Network network=Network.newNetwork();
    @Container static PostgreSQLContainer<?> postgres=new PostgreSQLContainer<>(DockerImageName.parse("postgres:17-alpine"))
            .withNetwork(network).withNetworkAliases("postgres");
    @Container static GenericContainer<?> redis=new GenericContainer<>(DockerImageName.parse("redis:7-alpine"))
            .withNetwork(network).withNetworkAliases("redis").withExposedPorts(6379);
    @Container static GenericContainer<?> minio=new GenericContainer<>(DockerImageName.parse("pgsty/minio:RELEASE.2026-08-04T00-00-00Z"))
            .withNetwork(network).withNetworkAliases("minio").withExposedPorts(9000)
            .withEnv("MINIO_ROOT_USER","mediafixture").withEnv("MINIO_ROOT_PASSWORD","public-media-fixture-password")
            .withCommand("server","/data").waitingFor(Wait.forHttp("/minio/health/ready").forPort(9000));
    @org.junit.jupiter.api.AfterAll static void closeNetwork() { network.close(); }
    final JsonMapper json=JsonMapper.builder().build();
    final CookieManager cookies=new CookieManager(null,CookiePolicy.ACCEPT_ALL);
    final HttpClient browser=HttpClient.newBuilder().cookieHandler(cookies).build();
    final HttpClient anonymous=HttpClient.newHttpClient();

    @Test void actualGatewayAuthorizesBeforeWarmCacheAndFailsClosedWithTwoApis() throws Exception {
        Path repo=Path.of("..").toAbsolutePath().normalize();
        String endpoint="http://"+minio.getHost()+":"+minio.getMappedPort(9000);
        try(var s3=S3Client.builder().endpointOverride(URI.create(endpoint)).region(Region.US_EAST_1).forcePathStyle(true)
                .httpClientBuilder(UrlConnectionHttpClient.builder()).credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create("mediafixture","public-media-fixture-password"))).build();
            var api1=api("api-1"); var api2=api("api-2");
            var edge=new GenericContainer<>(DockerImageName.parse(NGINX)).withNetwork(network).withNetworkAliases("media-edge")
                    .withEnv("MOVIE_MEDIA_EDGE_SECRET",MediaDeliveryGrantsTests.EDGE)
                    .withEnv("NGINX_ENVSUBST_FILTER","^MOVIE_MEDIA_EDGE_SECRET$")
                    .withCopyFileToContainer(MountableFile.forHostPath(repo.resolve("infrastructure/nginx/media-edge.conf.template")),"/etc/nginx/templates/default.conf.template")
                    .withTmpFs(Map.of("/tmp/media-cache","rw,size=64m,mode=1777"))
                    .withCreateContainerCmdModifier(cmd->cmd.getHostConfig().withMemory(128L*1024*1024).withNanoCPUs(500000000L))
                    .waitingFor(Wait.forLogMessage(".*start worker processes.*",1));
            var proxy=new GenericContainer<>(DockerImageName.parse(NGINX)).withNetwork(network).withExposedPorts(8080)
                    .withCopyFileToContainer(MountableFile.forHostPath(repo.resolve("infrastructure/nginx/default.conf")),"/etc/nginx/conf.d/default.conf")
                    .waitingFor(Wait.forHttp("/api/v1/health").forPort(8080))) {
            s3.createBucket(r->r.bucket("delivery-e2e"));
            api1.start(); api2.start(); edge.start(); proxy.start();
            var jdbc=new JdbcTemplate(new DriverManagerDataSource(postgres.getJdbcUrl(),postgres.getUsername(),postgres.getPassword()));
            UUID asset=UUID.randomUUID(),attempt=UUID.randomUUID(); String prefix="hls/"+asset+"/"+attempt+"/";
            jdbc.update("INSERT INTO media_assets(id,movie_id,created_by,state,expected_bytes,content_type,object_key,playable,manifest_key,verified_etag,uploaded_at) VALUES (?,?,?,'ready',4,'video/mp4',?,true,?,'fixture',CURRENT_TIMESTAMP)",
                    asset,UUID.randomUUID(),UUID.randomUUID(),"originals/"+asset+".mp4",prefix+"master.m3u8");
            Map<String,byte[]> objects=Map.of("master.m3u8","#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000\n180/index.m3u8\n".getBytes(),
                    "180/index.m3u8","#EXTM3U\n#EXTINF:2.0,\nsegment00000.ts\n#EXT-X-ENDLIST\n".getBytes(),"180/segment00000.ts",new byte[]{1,2,3,4});
            objects.forEach((file,bytes)->s3.putObject(r->r.bucket("delivery-e2e").key(prefix+file).contentType(file.endsWith(".ts")?"video/mp2t":"application/vnd.apple.mpegurl"),RequestBody.fromBytes(bytes)));
            s3.putObject(r->r.bucket("delivery-e2e").key("originals/"+asset+".mp4").contentType("video/mp4"),RequestBody.fromBytes(new byte[]{1,2,3,4}));
            String base="http://"+proxy.getHost()+":"+proxy.getMappedPort(8080);
            String admin=login(base,jdbc,"ADMIN"),viewer=login(base,jdbc,"VIEWER");
            String route="/api/v1/admin/media/assets/"+asset+"/preview";
            assertThat(post(base+route,viewer).statusCode()).isEqualTo(403);
            assertThat(browser.send(HttpRequest.newBuilder(URI.create(base+route)).header("Authorization","Bearer "+admin).POST(HttpRequest.BodyPublishers.noBody()).build(),HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(403);
            var preview=post(base+route,admin);
            assertThat(preview.statusCode()).withFailMessage(preview.body()).isEqualTo(200);
            assertThat(preview.headers().firstValue("cache-control")).hasValue("no-store");
            String path=json.readTree(preview.body()).get("manifestUrl").asText();
            assertThat(path).isEqualTo("/media/"+prefix+"master.m3u8");
            for(String file:objects.keySet()) {
                String url=base+"/media/"+prefix+file;
                var first=get(browser,url,null);
                assertThat(first.statusCode()).withFailMessage("%s\nGateway:\n%s\nAPI1:\n%s\nAPI2:\n%s",first.body(),edge.getLogs(),api1.getLogs(),api2.getLogs()).isEqualTo(200);
                assertThat(first.headers().firstValue("X-Media-Cache")).hasValue("MISS");
                assertThat(first.headers().firstValue("Cache-Control")).hasValue("no-store");
                s3.deleteObject(r->r.bucket("delivery-e2e").key(prefix+file));
                var hit=get(browser,url,null);
                assertThat(hit.statusCode()).isEqualTo(200);
                assertThat(hit.headers().firstValue("X-Media-Cache")).hasValue("HIT");
                assertThat(get(anonymous,url,null).statusCode()).isEqualTo(403);
            }
            String expired=new MediaDeliveryGrants(MediaDeliveryGrantsTests.SIGNING,MediaDeliveryGrantsTests.EDGE,
                    Clock.fixed(Instant.now().minusSeconds(120),ZoneOffset.UTC)).issue(asset,attempt).token();
            String wrongAsset=new MediaDeliveryGrants(MediaDeliveryGrantsTests.SIGNING,MediaDeliveryGrantsTests.EDGE).issue(UUID.randomUUID(),attempt).token();
            String wrongAttempt=new MediaDeliveryGrants(MediaDeliveryGrantsTests.SIGNING,MediaDeliveryGrantsTests.EDGE).issue(asset,UUID.randomUUID()).token();
            for(String token:List.of(expired,wrongAsset,wrongAttempt,"forged"))
                assertThat(get(anonymous,base+path,"movie-media="+token).statusCode()).isEqualTo(403);
            String valid=new MediaDeliveryGrants(MediaDeliveryGrantsTests.SIGNING,MediaDeliveryGrantsTests.EDGE).issue(asset,attempt).token();
            assertThat(get(anonymous,base+path,"movie-media="+valid+"; movie-media="+valid).statusCode()).isEqualTo(403);
            for(String suffix:List.of("%6daster.m3u8","master.m3u8?x=1","/master.m3u8"))
                assertThat(get(anonymous,base+"/media/"+prefix+suffix,"movie-media="+valid).statusCode()).isEqualTo(403);
            assertThat(get(anonymous,base+"/internal/media/content",null).statusCode()).isEqualTo(404);
            assertThat(get(anonymous,base+"/media/originals/"+asset+".mp4",null).statusCode()).isEqualTo(404);
            assertThat(get(anonymous,endpoint+"/delivery-e2e/"+prefix+"master.m3u8",null).statusCode()).isEqualTo(403);
            assertThat(get(anonymous,endpoint+"/delivery-e2e/originals/"+asset+".mp4",null).statusCode()).isEqualTo(403);
            for(var api:List.of(api1,api2)) {
                String direct="http://"+api.getHost()+":"+api.getMappedPort(8080)+"/internal/media/content";
                assertThat(anonymous.send(HttpRequest.newBuilder(URI.create(direct)).header("X-Media-Path",path).GET().build(),HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(403);
            }
            jdbc.update("UPDATE media_assets SET state='failed',playable=false WHERE id=?",asset);
            assertThat(get(browser,base+path,null).statusCode()).isEqualTo(403);
            jdbc.update("UPDATE media_assets SET state='ready',playable=true WHERE id=?",asset);
            // Restore the fixture for a fresh cookie jar in the saved HTTP requests.
            objects.forEach((file,bytes)->s3.putObject(r->r.bucket("delivery-e2e").key(prefix+file),RequestBody.fromBytes(bytes)));
            String cold=prefix+"180/segment00001.ts";
            s3.putObject(r->r.bucket("delivery-e2e").key(cold),RequestBody.fromBytes(new byte[]{1,2,3,4}));
            minio.getDockerClient().pauseContainerCmd(minio.getContainerId()).exec();
            try { assertThat(get(browser,base+"/media/"+cold,null).statusCode()).isEqualTo(503); }
            finally { minio.getDockerClient().unpauseContainerCmd(minio.getContainerId()).exec(); }
            assertThat(get(browser,base+"/media/"+cold,null).statusCode()).isEqualTo(200);
            if("true".equals(System.getenv("MOVIE_DELIVERY_POSTMAN"))) runPostman(repo,base,asset,admin);
            verifyViewerCacheAndDevices(base,jdbc,asset,prefix);
            // Authorizer outage must not serve an already warm cache.
            api1.stop(); api2.stop();
            assertThat(get(browser,base+path,null).statusCode()).isBetween(500,599);
            edge.stop();
            var unavailable=get(browser,base+path,null);
            assertThat(unavailable.statusCode()).isBetween(500,599);
            assertThat(unavailable.headers().firstValue("Cache-Control")).hasValue("no-store");
            System.out.println("PASS: private HLS hierarchy MISS/HIT; warm-cache unsigned/forged/expired/cross-asset/cross-attempt/revoked denial; direct origin/internal denial; authorization outage fails closed across two packaged APIs.");
        }
    }
    private GenericContainer<?> api(String alias) {
        return new GenericContainer<>(DockerImageName.parse(System.getenv().getOrDefault("MOVIE_MEDIA_API_IMAGE","movie-platform-delivery-api:local")))
                .withNetwork(network).withNetworkAliases(alias).withExposedPorts(8080)
                .withEnv("SPRING_PROFILES_ACTIVE","api")
                .withEnv("SPRING_DATASOURCE_URL","jdbc:postgresql://postgres:5432/"+postgres.getDatabaseName())
                .withEnv("SPRING_DATASOURCE_USERNAME",postgres.getUsername()).withEnv("SPRING_DATASOURCE_PASSWORD",postgres.getPassword())
                .withEnv("SPRING_DATA_REDIS_HOST","redis").withEnv("MOVIE_JWT_SECRET","public-test-fixture-signing-key-not-for-production")
                .withEnv("MOVIE_EMAIL_TOKEN_KEY","AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=")
                .withEnv("MOVIE_AUTH_COOKIE_SECURE","false").withEnv("MOVIE_MEDIA_DELIVERY_SIGNING_KEY",MediaDeliveryGrantsTests.SIGNING)
                .withEnv("MOVIE_MEDIA_EDGE_SECRET",MediaDeliveryGrantsTests.EDGE)
                .withEnv("MOVIE_MEDIA_ENDPOINT","http://minio:9000").withEnv("MOVIE_MEDIA_UPLOAD_ENDPOINT","http://minio:9000")
                .withEnv("MOVIE_MEDIA_REGION","us-east-1").withEnv("MOVIE_MEDIA_BUCKET","delivery-e2e")
                .withEnv("MOVIE_MEDIA_ACCESS_KEY","mediafixture").withEnv("MOVIE_MEDIA_SECRET_KEY","public-media-fixture-password")
                .withEnv("JAVA_TOOL_OPTIONS","-XX:MaxRAMPercentage=60")
                .withCreateContainerCmdModifier(cmd->cmd.getHostConfig().withMemory(512L*1024*1024).withNanoCPUs(1000000000L))
                .waitingFor(Wait.forHttp("/api/v1/health").forPort(8080).withStartupTimeout(Duration.ofMinutes(3)));
    }
    private void verifyViewerCacheAndDevices(String base,JdbcTemplate jdbc,UUID asset,String prefix) throws Exception {
        UUID account=UUID.randomUUID(),profile=UUID.randomUUID(),movie=UUID.randomUUID();
        String email=account+"@example.test";
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,?,'VIEWER',true)",account,email,"{bcrypt}"+new BCryptPasswordEncoder(4).encode("Delivery-fixture-password-42"));
        jdbc.update("INSERT INTO identity_profiles(id,account_id,slot,name) VALUES (?,?,1,'Main')",profile,account);
        jdbc.update("INSERT INTO catalog_movies(id,title,published) VALUES (?,'Viewer fixture',true)",movie);
        jdbc.update("UPDATE media_assets SET movie_id=? WHERE id=?",movie,asset);
        jdbc.update("INSERT INTO billing_accounts(account_id,checkout_id,checkout_expires_at,status,period_end) VALUES (?,?,CURRENT_TIMESTAMP+INTERVAL '1 hour','active',CURRENT_TIMESTAMP+INTERVAL '1 day')",account,UUID.randomUUID());
        HttpClient viewer=viewerClient(); String token=viewerLogin(viewer,base,email);
        String body=json.writeValueAsString(Map.of("profileId",profile,"movieId",movie));
        var created=viewerRequest(viewer,base,"/api/v1/playback/sessions",token,"POST",body);
        assertThat(created.statusCode()).isEqualTo(201);
        String path="/media/"+prefix+"master.m3u8";
        var hit=get(viewer,base+path,null);
        assertThat(hit.statusCode()).isEqualTo(200);
        assertThat(hit.headers().firstValue("X-Media-Cache")).hasValue("HIT");
        jdbc.update("UPDATE identity_accounts SET email_verified=false WHERE id=?",account);
        assertThat(get(viewer,base+path,null).statusCode()).isEqualTo(403);
        jdbc.update("UPDATE identity_accounts SET email_verified=true WHERE id=?",account);
        jdbc.update("UPDATE billing_accounts SET status='canceled' WHERE account_id=?",account);
        assertThat(get(viewer,base+path,null).statusCode()).isEqualTo(403);
        jdbc.update("UPDATE billing_accounts SET status='active' WHERE account_id=?",account);
        assertThat(get(viewer,base+path,null).statusCode()).isEqualTo(200);
        String id=json.readTree(created.body()).get("id").asText();
        assertThat(viewerRequest(viewer,base,"/api/v1/playback/sessions/"+id,token,"DELETE","").statusCode()).isEqualTo(204);
        assertThat(get(viewer,base+path,null).statusCode()).isEqualTo(403);
        var clients=List.of(viewerClient(),viewerClient(),viewerClient());
        var tokens=new ArrayList<String>();
        for(var client:clients) tokens.add(viewerLogin(client,base,email));
        redis.getDockerClient().pauseContainerCmd(redis.getContainerId()).exec();
        try(var pool=java.util.concurrent.Executors.newFixedThreadPool(3)) {
            var calls=new ArrayList<java.util.concurrent.Future<Integer>>();
            for(int n=0;n<3;n++) { final int index=n; calls.add(pool.submit(()->viewerRequest(clients.get(index),base,"/api/v1/playback/sessions",tokens.get(index),"POST",body).statusCode())); }
            var statuses=new ArrayList<Integer>();
            for(var call:calls) statuses.add(call.get(30,java.util.concurrent.TimeUnit.SECONDS));
            assertThat(statuses).containsExactlyInAnyOrder(201,201,409);
        } finally { redis.getDockerClient().unpauseContainerCmd(redis.getContainerId()).exec(); }
        System.out.println("PASS: Viewer warm-cache entitlement/verification/closed-session denial; three devices across two APIs admit exactly two even during Redis outage.");
    }
    private HttpClient viewerClient() { return HttpClient.newBuilder().cookieHandler(new CookieManager(null,CookiePolicy.ACCEPT_ALL)).build(); }
    private String viewerLogin(HttpClient client,String base,String email) throws Exception {
        String csrf=json.readTree(get(client,base+"/api/v1/auth/csrf",null).body()).get("token").asText();
        var response=client.send(HttpRequest.newBuilder(URI.create(base+"/api/v1/auth/login")).header("X-CSRF-TOKEN",csrf).header("Content-Type","application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("email",email,"password","Delivery-fixture-password-42")))).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        return json.readTree(response.body()).get("accessToken").asText();
    }
    private HttpResponse<String> viewerRequest(HttpClient client,String base,String path,String token,String method,String body) throws Exception {
        String csrf=json.readTree(get(client,base+"/api/v1/auth/csrf",null).body()).get("token").asText();
        return client.send(HttpRequest.newBuilder(URI.create(base+path)).timeout(Duration.ofSeconds(25)).header("Authorization","Bearer "+token).header("X-CSRF-TOKEN",csrf)
                .header("Content-Type","application/json").method(method,HttpRequest.BodyPublishers.ofString(body)).build(),HttpResponse.BodyHandlers.ofString());
    }
    private String login(String base,JdbcTemplate jdbc,String role) throws Exception {
        UUID id=UUID.randomUUID(); String email=id+"@example.com";
        jdbc.update("INSERT INTO identity_accounts(id,email,password_hash,role,email_verified) VALUES (?,?,?,?,true)",
                id,email,"{bcrypt}"+new BCryptPasswordEncoder(4).encode("Delivery-fixture-password-42"),role);
        String csrf=json.readTree(get(browser,base+"/api/v1/auth/csrf",null).body()).get("token").asText();
        var response=browser.send(HttpRequest.newBuilder(URI.create(base+"/api/v1/auth/login")).header("X-CSRF-TOKEN",csrf)
                .header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("email",email,"password","Delivery-fixture-password-42")))).build(),HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        return json.readTree(response.body()).get("accessToken").asText();
    }
    private HttpResponse<String> post(String url,String token) throws Exception {
        URI uri=URI.create(url); String base=uri.getScheme()+"://"+uri.getAuthority();
        String csrf=json.readTree(get(browser,base+"/api/v1/auth/csrf",null).body()).get("token").asText();
        return browser.send(HttpRequest.newBuilder(uri).header("Authorization","Bearer "+token).header("X-CSRF-TOKEN",csrf)
                .POST(HttpRequest.BodyPublishers.noBody()).build(),HttpResponse.BodyHandlers.ofString());
    }
    private HttpResponse<String> get(HttpClient client,String url,String cookie) throws Exception {
        var builder=HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(20)).GET();
        if(cookie!=null) builder.header("Cookie",cookie);
        return client.send(builder.build(),HttpResponse.BodyHandlers.ofString());
    }
    private void runPostman(Path repo,String base,UUID asset,String admin) throws Exception {
        String command=System.getProperty("os.name").startsWith("Windows")?"postman.exe":"postman";
        var process=new ProcessBuilder(command,"collection","run",repo.resolve("postman/collections/media-delivery-admin").toString(),
                "--env-var","base_url="+base,"--env-var","media_asset_id="+asset,"--env-var","admin_access_token="+admin,"--no-report-events")
                .redirectErrorStream(true).start();
        String output=new String(process.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8);
        assertThat(process.waitFor()).withFailMessage(output.replace(admin,"[redacted]")).isZero();
        System.out.println(output.replace(admin,"[redacted]"));
    }
}
