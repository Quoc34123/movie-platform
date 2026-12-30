package com.movieplatform.activity.internal;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;

/** Conservative checkpoint evidence, independent of the stored resume position. */
record ViewObservation(double position,Instant observedAt,double seconds,LocalDate day,boolean recorded) {
    static ViewObservation start(double position,Instant now) {
        return new ViewObservation(position,now,0,now.atOffset(ZoneOffset.UTC).toLocalDate(),false);
    }
    ViewObservation advance(double nextPosition,Instant now) {
        LocalDate today=now.atOffset(ZoneOffset.UTC).toLocalDate();
        boolean sameDay=today.equals(day);
        Instant midnight=today.atStartOfDay().toInstant(ZoneOffset.UTC);
        Instant baseline=observedAt.isBefore(midnight)?midnight:observedAt;
        double elapsed=Math.max(0,Duration.between(baseline,now).toNanos()/1_000_000_000d);
        double forward=Math.max(0,nextPosition-position);
        // Large jumps are seeks. Gaps cannot stand in for uninterrupted viewing.
        double credit=forward>elapsed*4+2?0:Math.min(15,Math.min(elapsed,forward));
        return new ViewObservation(nextPosition,now,Math.min(30,(sameDay?seconds:0)+credit),today,sameDay && recorded);
    }
}
