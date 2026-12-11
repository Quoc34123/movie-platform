package com.movieplatform.catalog.internal;

import java.math.BigInteger;
import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.concurrent.ThreadLocalRandom;

final class CatalogTmdbRetry {
    private CatalogTmdbRetry() {}
    static Duration retryAfter(String value, Instant now) {
        if (value == null || value.length() > 128) return Duration.ZERO;
        String text=value.trim();
        if (text.matches("[0-9]+")) return Duration.ofSeconds(new BigInteger(text).min(BigInteger.valueOf(900)).longValue());
        try {
            Duration delay=Duration.between(now, ZonedDateTime.parse(text, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant());
            return delay.isNegative() ? Duration.ZERO : delay.compareTo(Duration.ofMinutes(15)) > 0 ? Duration.ofMinutes(15) : delay;
        } catch (DateTimeParseException failure) { return Duration.ZERO; }
    }
    static Duration delay(int attempt, Duration retryAfter) {
        long cap=Math.min(300_000L, 2_000L << Math.min(8, Math.max(0, attempt-1)));
        long jitter=ThreadLocalRandom.current().nextLong(cap/2, cap+1);
        return Duration.ofMillis(Math.min(900_000L, Math.max(jitter, retryAfter.toMillis())));
    }
}
