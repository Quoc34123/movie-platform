package com.movieplatform.playback;

/** Safe HTTP category for a denied checkpoint. No private session details. */
public final class PlaybackProgressDenied extends RuntimeException {
    private final int status;
    public PlaybackProgressDenied(int status) { this.status=status; }
    public int status() { return status; }
}
