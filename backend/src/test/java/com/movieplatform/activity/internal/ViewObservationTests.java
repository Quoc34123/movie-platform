package com.movieplatform.activity.internal;

import org.junit.jupiter.api.Test;
import java.time.Instant;
import static org.assertj.core.api.Assertions.assertThat;

class ViewObservationTests {
    private final Instant start=Instant.parse("2026-12-30T12:00:00Z");

    @Test void requiresThirtyObservedSecondsRatherThanAnExistingResumePosition() {
        var observation=ViewObservation.start(1200,start);
        observation=observation.advance(1210,start.plusSeconds(10));
        assertThat(observation.seconds()).isEqualTo(10);
        observation=observation.advance(1229,start.plusSeconds(29));
        assertThat(observation.seconds()).isEqualTo(25); // delayed checkpoints contribute at most 15 seconds
        observation=observation.advance(1234,start.plusSeconds(34));
        assertThat(observation.seconds()).isEqualTo(30);
    }
    @Test void seekingForwardAndRewindingDoNotAddUnwatchedTime() {
        var observation=ViewObservation.start(0,start).advance(1200,start.plusSeconds(1));
        assertThat(observation.seconds()).isZero();
        observation=observation.advance(1210,start.plusSeconds(11));
        assertThat(observation.seconds()).isEqualTo(10);
        observation=observation.advance(500,start.plusSeconds(21));
        assertThat(observation.seconds()).isEqualTo(10);
    }
    @Test void pausesAndDuplicatePositionsAddNoCredit() {
        var observation=ViewObservation.start(10,start).advance(10,start.plusSeconds(60));
        assertThat(observation.seconds()).isZero();
        assertThat(observation.advance(10,start.plusSeconds(61)).seconds()).isZero();
    }
    @Test void boundsCreditByWallTimeWhenPlayingAtDoubleSpeed() {
        assertThat(ViewObservation.start(0,start).advance(20,start.plusSeconds(10)).seconds()).isEqualTo(10);
    }
    @Test void newUtcDayRequiresFreshCreditAndUsesOnlyTimeAfterMidnight() {
        Instant midnight=Instant.parse("2026-12-31T00:00:00Z");
        var old=ViewObservation.start(0,midnight.minusSeconds(40));
        old=old.advance(10,midnight.minusSeconds(30)).advance(20,midnight.minusSeconds(20)).advance(30,midnight.minusSeconds(10));
        var recorded=new ViewObservation(old.position(),old.observedAt(),old.seconds(),old.day(),true);
        var next=recorded.advance(45,midnight.plusSeconds(5));
        assertThat(next.seconds()).isEqualTo(5);
        assertThat(next.recorded()).isFalse();
        assertThat(next.day().toString()).isEqualTo("2026-12-31");
    }
    @Test void restartingResetsCreditAndDoesNotCountTheRestoredPosition() {
        var restarted=ViewObservation.start(900,start);
        assertThat(restarted.advance(900,start.plusSeconds(1)).seconds()).isZero();
        assertThat(restarted.seconds()).isZero();
    }
}
