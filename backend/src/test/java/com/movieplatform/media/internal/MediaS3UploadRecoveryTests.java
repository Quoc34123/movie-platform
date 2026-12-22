package com.movieplatform.media.internal;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class MediaS3UploadRecoveryTests {
    @TempDir Path work;

    @Test void retriesConditionalConflictWhenHeadIsTemporarilyUnavailable() throws Exception {
        byte[] contents = "segment bytes".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        Path file = work.resolve("segment.ts");
        Files.write(file, contents);
        String identity = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(contents));
        var puts = new AtomicInteger();
        var heads = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            try (exchange) {
                exchange.getRequestBody().transferTo(java.io.OutputStream.nullOutputStream());
                if (exchange.getRequestMethod().equals("PUT")) {
                    exchange.sendResponseHeaders(puts.incrementAndGet() == 1 ? 503 : 412, -1);
                } else if (exchange.getRequestMethod().equals("HEAD")) {
                    if (heads.incrementAndGet() < 3) exchange.sendResponseHeaders(503, -1);
                    else {
                        exchange.getResponseHeaders().set("Content-Length", Integer.toString(contents.length));
                        exchange.getResponseHeaders().set("Content-Type", "video/mp2t");
                        exchange.getResponseHeaders().set("x-amz-meta-media-identity", identity);
                        exchange.sendResponseHeaders(200, -1);
                    }
                } else exchange.sendResponseHeaders(405, -1);
            }
        });
        server.start();
        String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
        try (var store = new MediaS3ObjectStore(endpoint, endpoint, "us-east-1", "fixture", "fixture", "fixture")) {
            assertThatCode(() -> store.upload("hls/fixture/segment.ts", file, "video/mp2t")).doesNotThrowAnyException();
            assertThat(puts).hasValue(3);
            assertThat(heads).hasValue(3);
        } finally { server.stop(0); }
    }

    @Test void mismatchedExistingObjectIsPermanent() throws Exception {
        Path file = work.resolve("segment.ts");
        Files.writeString(file, "segment bytes");
        var puts = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            try (exchange) {
                exchange.getRequestBody().transferTo(java.io.OutputStream.nullOutputStream());
                if (exchange.getRequestMethod().equals("PUT")) {
                    puts.incrementAndGet(); exchange.sendResponseHeaders(412, -1);
                } else {
                    exchange.getResponseHeaders().set("Content-Length", "13");
                    exchange.getResponseHeaders().set("Content-Type", "video/mp2t");
                    exchange.getResponseHeaders().set("x-amz-meta-media-identity", "different");
                    exchange.sendResponseHeaders(200, -1);
                }
            }
        });
        server.start();
        String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
        try (var store = new MediaS3ObjectStore(endpoint, endpoint, "us-east-1", "fixture", "fixture", "fixture")) {
            assertThatThrownBy(() -> store.upload("hls/fixture/segment.ts", file, "video/mp2t"))
                    .isInstanceOfSatisfying(ProcessingFailure.class, failure -> assertThat(failure.retryable()).isFalse());
            assertThat(puts).hasValue(1);
        } finally { server.stop(0); }
    }
}
