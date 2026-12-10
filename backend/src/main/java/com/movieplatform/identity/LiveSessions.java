package com.movieplatform.identity;
import java.util.UUID;
/** Authoritative current login-session check for revocable business capabilities. */
public interface LiveSessions { boolean isActive(UUID accountId,UUID sessionId); }
