package com.movieplatform.media.internal;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.retry.RetryPolicy;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;

import java.net.URI;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

@Component
class MediaS3ObjectStore implements MediaObjectStore, MediaProcessingStorage, MediaDeliveryStorage, AutoCloseable {
    private final String endpoint, uploadEndpoint, region, bucket, access, secret;
    private S3Client client, transferClient, uploadClient;
    private S3Presigner signer;
    private final java.util.concurrent.Semaphore deliveryReads=new java.util.concurrent.Semaphore(2);

    @Override public byte[] read(String key) {
        // Defense in depth: even internal callers cannot turn this into an originals/general S3 proxy.
        if(key==null || !key.matches("hls/"+MediaDeliveryGrants.UUID_PATTERN+"/"+MediaDeliveryGrants.UUID_PATTERN+
                "/(?:master\\.m3u8|(?:[2-9]|[1-9][0-9]{1,3})/(?:index\\.m3u8|segment[0-9]{5}\\.ts))")) throw new MediaProblem(403);
        if(!deliveryReads.tryAcquire()) throw new MediaProblem(503);
        try {
            initialize();
            int limit=key.endsWith(".ts")?16*1024*1024:256*1024;
            try(var response=client.getObject(request->request.bucket(bucket).key(key))) {
                long length=response.response().contentLength();
                if(length<1 || length>limit) throw new MediaProblem(503);
                byte[] bytes=response.readNBytes(limit+1);
                if(bytes.length!=length || bytes.length>limit) throw new MediaProblem(503);
                return bytes;
            }
        } catch(S3Exception failure) { throw new MediaProblem(failure.statusCode()==404?404:503); }
        catch(SdkException | java.io.IOException unavailable) { throw new MediaProblem(503); }
        finally { deliveryReads.release(); }
    }

    MediaS3ObjectStore(@Value("${movie.media.endpoint:}") String endpoint,
                       @Value("${movie.media.upload-endpoint:}") String uploadEndpoint,
                       @Value("${movie.media.region:auto}") String region,
                       @Value("${movie.media.bucket:movie-platform-media}") String bucket,
                       @Value("${movie.media.access-key:}") String access,
                       @Value("${movie.media.secret-key:}") String secret) {
        this.endpoint = endpoint; this.uploadEndpoint = uploadEndpoint; this.region = region;
        this.bucket = bucket; this.access = access; this.secret = secret;
    }

    private synchronized void initialize() {
        if (client != null) return;
        if (endpoint.isBlank() || uploadEndpoint.isBlank() || access.isBlank() || secret.isBlank() || bucket.isBlank()) throw new MediaProblem(503);
        try {
            URI internal = endpoint(endpoint), upload = endpoint(uploadEndpoint);
            var credentials = StaticCredentialsProvider.create(AwsBasicCredentials.create(access, secret));
            signer = S3Presigner.builder().endpointOverride(upload).region(Region.of(region)).credentialsProvider(credentials)
                    .serviceConfiguration(S3Configuration.builder().pathStyleAccessEnabled(true).checksumValidationEnabled(false).build()).build();
            client = S3Client.builder().endpointOverride(internal).region(Region.of(region)).credentialsProvider(credentials)
                    .forcePathStyle(true).httpClientBuilder(UrlConnectionHttpClient.builder().connectionTimeout(Duration.ofSeconds(2)).socketTimeout(Duration.ofSeconds(5)))
                    .overrideConfiguration(config -> config.apiCallTimeout(Duration.ofSeconds(8)).apiCallAttemptTimeout(Duration.ofSeconds(6)).retryPolicy(RetryPolicy.none()))
                    .build();
            transferClient = S3Client.builder().endpointOverride(internal).region(Region.of(region)).credentialsProvider(credentials)
                    .forcePathStyle(true).httpClientBuilder(UrlConnectionHttpClient.builder().connectionTimeout(Duration.ofSeconds(2)).socketTimeout(Duration.ofMinutes(5)))
                    .overrideConfiguration(config -> config.apiCallTimeout(Duration.ofMinutes(30)).apiCallAttemptTimeout(Duration.ofMinutes(20)).retryPolicy(RetryPolicy.none())).build();
            uploadClient = S3Client.builder().endpointOverride(internal).region(Region.of(region)).credentialsProvider(credentials)
                    .forcePathStyle(true).httpClientBuilder(UrlConnectionHttpClient.builder().connectionTimeout(Duration.ofSeconds(2)).socketTimeout(Duration.ofSeconds(30)))
                    .overrideConfiguration(config -> config.apiCallTimeout(Duration.ofSeconds(120)).apiCallAttemptTimeout(Duration.ofSeconds(90)).retryPolicy(RetryPolicy.none())).build();
        } catch (IllegalArgumentException | SdkException invalidConfiguration) { throw new MediaProblem(503); }
    }

    @Override public SignedUpload grant(String key, long bytes, String contentType, Duration ttl) {
        initialize();
        try {
            var request = signer.presignPutObject(presign -> presign.signatureDuration(ttl).putObjectRequest(
                    PutObjectRequest.builder().bucket(bucket).key(key).contentType(contentType).contentLength(bytes).ifNoneMatch("*").build()));
            Map<String,String> headers = new LinkedHashMap<>();
            request.signedHeaders().forEach((name, values) -> { if (!name.equalsIgnoreCase("host")) headers.put(name, String.join(",", values)); });
            // Refuse a provider/SDK configuration that silently weakens the write-once grant.
            if (!headers.containsKey("content-length") || !headers.containsKey("content-type") || !headers.containsKey("if-none-match")) throw new MediaProblem(503);
            return new SignedUpload(request.url().toExternalForm(), Map.copyOf(headers));
        } catch (SdkException unavailable) { throw new MediaProblem(503); }
    }

    @Override public String beginMultipart(String key, String contentType, String identity) {
        initialize();
        try { return client.createMultipartUpload(r -> r.bucket(bucket).key(key).contentType(contentType).metadata(Map.of("media-identity",identity))).uploadId(); }
        catch (SdkException failure) { throw new MediaProblem(503); }
    }
    @Override public java.util.List<ProviderPart> listParts(String key, String uploadId) {
        initialize();
        try {
            var parts = new java.util.ArrayList<ProviderPart>(); Integer marker=null;
            for(int page=0;page<100;page++) {
                Integer current=marker;
                var response=client.listParts(r->r.bucket(bucket).key(key).uploadId(uploadId).partNumberMarker(current));
                response.parts().forEach(p->parts.add(new ProviderPart(p.partNumber(),p.size(),p.eTag())));
                if(!Boolean.TRUE.equals(response.isTruncated())) return java.util.List.copyOf(parts);
                marker=response.nextPartNumberMarker();
                if(marker==null) throw new MediaProblem(503);
            }
            throw new MediaProblem(503);
        } catch(S3Exception failure) { throw new MediaProblem(failure.statusCode()==404?409:503); }
        catch(SdkException failure) { throw new MediaProblem(503); }
    }
    @Override public SignedUpload grantPart(String key,String uploadId,int number,long bytes,Duration ttl) {
        initialize();
        try {
            var signed=signer.presignUploadPart(r->r.signatureDuration(ttl).uploadPartRequest(p->p.bucket(bucket).key(key).uploadId(uploadId).partNumber(number).contentLength(bytes)));
            Map<String,String> headers=new LinkedHashMap<>();
            signed.signedHeaders().forEach((name,values)-> { if(!name.equalsIgnoreCase("host")) headers.put(name,String.join(",",values)); });
            if(headers.keySet().stream().noneMatch(n->n.equalsIgnoreCase("content-length"))) throw new MediaProblem(503);
            return new SignedUpload(signed.url().toExternalForm(),Map.copyOf(headers));
        } catch(SdkException failure) { throw new MediaProblem(503); }
    }
    @Override public void completeMultipart(String key,String uploadId,java.util.List<ProviderPart> parts) {
        initialize();
        try {
            var completed=parts.stream().map(p->software.amazon.awssdk.services.s3.model.CompletedPart.builder().partNumber(p.partNumber()).eTag(p.etag()).build()).toList();
            client.completeMultipartUpload(r->r.bucket(bucket).key(key).uploadId(uploadId).ifNoneMatch("*").multipartUpload(m->m.parts(completed)));
        } catch(SdkException failure) { throw new MediaProblem(503); }
    }
    @Override public void abortMultipart(String key,String uploadId) {
        initialize();
        try { client.abortMultipartUpload(r->r.bucket(bucket).key(key).uploadId(uploadId)); }
        catch(S3Exception failure) { if(failure.statusCode()!=404) throw new MediaProblem(503); }
        catch(SdkException failure) { throw new MediaProblem(503); }
    }

    @Override public StoredObject head(String key) {
        initialize();
        try {
            var object = client.headObject(request -> request.bucket(bucket).key(key));
            return new StoredObject(object.contentLength(), object.contentType(), object.eTag(), object.metadata().get("media-identity"));
        } catch (S3Exception failure) { throw new MediaProblem(failure.statusCode() == 404 ? 409 : 503); }
        catch (SdkException unavailable) { throw new MediaProblem(503); }
    }

    @Override public void delete(String key) {
        initialize();
        try { client.deleteObject(request -> request.bucket(bucket).key(key)); }
        catch (SdkException unavailable) { throw new MediaProblem(503); }
    }

    @Override public void download(String key,String etag,long bytes,java.nio.file.Path target,java.time.Instant deadline) {
        initialize();
        try(var response=transferClient.getObject(request->request.bucket(bucket).key(key).ifMatch(etag))) {
            if(bytes<1 || bytes>1073741824L || response.response().contentLength()!=bytes || !"video/mp4".equals(response.response().contentType())) throw new ProcessingFailure(false);
            try(var output=java.nio.file.Files.newOutputStream(target,java.nio.file.StandardOpenOption.CREATE_NEW)) {
                long copied=0; byte[] buffer=new byte[65536]; int read;
                while((read=response.read(buffer))!=-1) {
                    ProcessingFailure.checkDeadline(deadline);
                    copied+=read;
                    if(copied>bytes) throw new ProcessingFailure(false);
                    output.write(buffer,0,read);
                }
                if(copied!=bytes) throw new ProcessingFailure(false);
            }
        } catch(S3Exception failure) { throw new ProcessingFailure(failure.statusCode()!=404 && failure.statusCode()!=412); }
        catch(SdkException | java.io.IOException unavailable) { throw new ProcessingFailure(true); }
    }

    @Override public void upload(String key,java.nio.file.Path source,String contentType) {
        initialize();
        final long length;
        final String identity;
        try {
            length=java.nio.file.Files.size(source);
            var digest=java.security.MessageDigest.getInstance("SHA-256");
            try(var input=java.nio.file.Files.newInputStream(source)) {
                byte[] buffer=new byte[65536]; int count;
                while((count=input.read(buffer))!=-1) digest.update(buffer,0,count);
            }
            identity=java.util.HexFormat.of().formatHex(digest.digest());
        } catch(java.io.IOException | java.security.NoSuchAlgorithmException failure) { throw new ProcessingFailure(false); }
        for(int attempt=0;attempt<3;attempt++) {
            try {
                uploadClient.putObject(request->request.bucket(bucket).key(key).contentType(contentType).ifNoneMatch("*").metadata(Map.of("media-identity",identity)),
                        software.amazon.awssdk.core.sync.RequestBody.fromFile(source));
                return;
            } catch(SdkException failure) {
                try {
                    var stored=client.headObject(request->request.bucket(bucket).key(key));
                    if(stored.contentLength()==length && identity.equals(stored.metadata().get("media-identity")) && contentType.equals(stored.contentType())) return;
                    throw new ProcessingFailure(false);
                } catch(S3Exception headFailure) {
                    if(headFailure.statusCode()!=404 && headFailure.statusCode()<500) throw new ProcessingFailure(false);
                } catch(SdkException ignored) { }
                if(failure instanceof S3Exception s3 && s3.statusCode()<500 && s3.statusCode()!=409 && s3.statusCode()!=412 && s3.statusCode()!=429) throw new ProcessingFailure(false);
            }
        }
        throw new ProcessingFailure(true);
    }

    @Override public void deletePrefix(String prefix) {
        if(!prefix.matches("hls/[0-9a-f-]{36}/(?:[0-9a-f-]{36}/)?")) throw new ProcessingFailure(false);
        initialize();
        try {
            String continuation=null;
            for(int page=0;page<1000;page++) {
                String token=continuation;
                var listing=client.listObjectsV2(request->request.bucket(bucket).prefix(prefix).maxKeys(1000).continuationToken(token));
                var keys=listing.contents().stream().map(value->software.amazon.awssdk.services.s3.model.ObjectIdentifier.builder().key(value.key()).build()).toList();
                if(!keys.isEmpty()) {
                    var result=client.deleteObjects(request->request.bucket(bucket).delete(value->value.objects(keys).quiet(true)));
                    if(!result.errors().isEmpty()) throw new ProcessingFailure(true);
                }
                if(!Boolean.TRUE.equals(listing.isTruncated())) return;
                continuation=listing.nextContinuationToken();
            }
            throw new ProcessingFailure(true);
        } catch(SdkException unavailable) { throw new ProcessingFailure(true); }
    }

    private static URI endpoint(String value) {
        URI uri = URI.create(value);
        boolean local = "localhost".equals(uri.getHost()) || "127.0.0.1".equals(uri.getHost()) || "minio".equals(uri.getHost());
        if (uri.getHost() == null || uri.getUserInfo() != null || uri.getRawQuery() != null || uri.getFragment() != null
                || !("https".equals(uri.getScheme()) || local && "http".equals(uri.getScheme()))) throw new IllegalArgumentException("Invalid storage endpoint");
        return uri;
    }

    @jakarta.annotation.PreDestroy
    @Override public synchronized void close() {
        if (client != null) client.close();
        if (transferClient != null) transferClient.close();
        if (uploadClient != null) uploadClient.close();
        if (signer != null) signer.close();
    }
}
