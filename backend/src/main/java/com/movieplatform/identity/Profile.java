package com.movieplatform.identity;

import java.util.UUID;

/** Public projection; no credentials, account details or persistence internals. */
public record Profile(UUID id, String name) { }
