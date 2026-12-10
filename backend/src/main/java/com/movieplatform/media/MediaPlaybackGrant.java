package com.movieplatform.media;
import java.time.Instant;
/** Token is for an HttpOnly cookie only; never serialize this internal contract to an API response. */
public record MediaPlaybackGrant(String manifestUrl,String token,Instant expiresAt) {
    @Override public String toString() { return "MediaPlaybackGrant[redacted]"; }
}
