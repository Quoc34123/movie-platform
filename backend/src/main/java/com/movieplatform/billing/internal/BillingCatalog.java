package com.movieplatform.billing.internal;

import java.util.List;
import com.movieplatform.shared.PlaybackLimits;

/** The fixed sandbox policy also checked against the provider before checkout. */
final class BillingCatalog {
    static final int PREMIUM_AMOUNT = 1000;
    static final String CURRENCY = "usd", INTERVAL = "month";
    static List<Plan> plans() {
        return List.of(
            new Plan("free", "Free", 0, CURRENCY, null, "Available source quality", PlaybackLimits.SIMULTANEOUS_SESSIONS,
                List.of("Browse the published catalog", "Save titles to your watchlist", "Watch available trailers"), false),
            new Plan("premium", "Premium", PREMIUM_AMOUNT, CURRENCY, INTERVAL, "Available source quality", PlaybackLimits.SIMULTANEOUS_SESSIONS,
                List.of("Everything in Free", "Full-film playback when media is available", "Resume films from saved progress", "Cancel at the end of the current period"), true));
    }
    record Plan(String id, String name, int amountMinor, String currency, String interval, String quality,
                int simultaneousStreams, List<String> features, boolean fullFilmPlayback) { }
    private BillingCatalog() { }
}
