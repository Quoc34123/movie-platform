package com.movieplatform.media.internal;

/** Reads only a previously authorized immutable HLS key, never originals. */
interface MediaDeliveryStorage {
    byte[] read(String key);
}
