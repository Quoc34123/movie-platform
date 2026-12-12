package com.movieplatform.catalog.internal;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import java.time.Duration;
import java.util.List;
import java.util.UUID;

/** Single-Redis owner leases. Every mutation is fenced in the same atomic script. */
final class CatalogCacheLease {
    private static final DefaultRedisScript<Long> PUBLISH=new DefaultRedisScript<>("""
            if redis.call('get', KEYS[1]) == ARGV[1] then
              redis.call('set', KEYS[2], ARGV[2], 'EX', ARGV[3])
              return 1
            end
            return 0
            """, Long.class);
    private static final DefaultRedisScript<Long> RELEASE=new DefaultRedisScript<>("""
            if redis.call('get', KEYS[1]) == ARGV[1] then
              return redis.call('del', KEYS[1])
            end
            return 0
            """, Long.class);
    private final StringRedisTemplate redis;
    CatalogCacheLease(StringRedisTemplate redis) { this.redis=redis; }
    String acquire(String key) {
        String owner=UUID.randomUUID().toString();
        return Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(key+":fill",owner,Duration.ofSeconds(10))) ? owner : null;
    }
    boolean publish(String key,String owner,String payload,int seconds) {
        return Long.valueOf(1).equals(redis.execute(PUBLISH,List.of(key+":fill",key),owner,payload,Integer.toString(seconds)));
    }
    void release(String key,String owner) { redis.execute(RELEASE,List.of(key+":fill"),owner); }
}
