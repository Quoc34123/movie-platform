package com.movieplatform.identity.internal;

import com.movieplatform.TestcontainersConfiguration;
import io.lettuce.core.ClientOptions;
import io.lettuce.core.SocketOptions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.test.context.ActiveProfiles;
import java.net.ServerSocket;
import java.time.Duration;
import java.util.ArrayList;
import java.util.concurrent.*;
import static org.assertj.core.api.Assertions.*;

@SpringBootTest
@ActiveProfiles("api")
@Import(TestcontainersConfiguration.class)
class AuthRateLimiterTests {
    @Autowired StringRedisTemplate redis;

    @BeforeEach
    void clean() {
        var keys = redis.keys("movie:auth:*");
        if (keys != null && !keys.isEmpty()) redis.delete(keys);
    }

    @Test
    void independentLimitersShareAnAtomicCounterWithExpiryAndNoPlaintextKeys() throws Exception {
        var first = new AuthRateLimiter(redis);
        var second = new AuthRateLimiter(new StringRedisTemplate(redis.getConnectionFactory()));
        var start = new CountDownLatch(1);
        try (var executor = Executors.newFixedThreadPool(10)) {
            var results = new ArrayList<Future<Boolean>>();
            for (int i = 0; i < 10; i++) {
                var limiter = i % 2 == 0 ? first : second;
                results.add(executor.submit(() -> {
                    start.await();
                    try { limiter.account(" SAME@example.com "); return true; }
                    catch (AuthFailure failure) { assertThat(failure.status()).isEqualTo(429); return false; }
                }));
            }
            start.countDown();
            int passed = 0;
            for (var result : results) if (result.get(10, TimeUnit.SECONDS)) passed++;
            assertThat(passed).isEqualTo(5);
        }
        var keys = redis.keys("movie:auth:account:*");
        assertThat(keys).hasSize(1);
        String key = keys.iterator().next();
        assertThat(key).doesNotContain("same@example.com");
        assertThat(redis.getExpire(key)).isBetween(1L, 60L);
    }

    @Test
    void unavailableRedisFailsClosedWith503() throws Exception {
        int unusedPort;
        try (var socket = new ServerSocket(0)) { unusedPort = socket.getLocalPort(); }
        var client = LettuceClientConfiguration.builder().commandTimeout(Duration.ofMillis(200))
                .shutdownTimeout(Duration.ofMillis(100))
                .clientOptions(ClientOptions.builder().autoReconnect(false).socketOptions(
                        SocketOptions.builder().connectTimeout(Duration.ofMillis(200)).build()).build()).build();
        var factory = new LettuceConnectionFactory(new RedisStandaloneConfiguration("127.0.0.1", unusedPort), client);
        factory.afterPropertiesSet();
        factory.start();
        try {
            var limiter = new AuthRateLimiter(new StringRedisTemplate(factory));
            assertThatThrownBy(() -> limiter.ip("192.0.2.1")).isInstanceOfSatisfying(AuthFailure.class,
                    failure -> assertThat(failure.status()).isEqualTo(503));
        } finally { factory.destroy(); }
    }
}
