package com.movieplatform.playback.internal;

import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.media.MediaDeliveryUnavailable;
import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.net.URI;
import java.time.Instant;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/playback/sessions")
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class PlaybackController {
    private final PlaybackSessions sessions;
    private final ApiErrorWriter errors;
    private final boolean secure;
    PlaybackController(PlaybackSessions sessions,ApiErrorWriter errors,@Value("${movie.identity.cookie-secure:true}") boolean secure) { this.sessions=sessions; this.errors=errors; this.secure=secure; }
    @PostMapping
    ResponseEntity<PlaybackResponse> create(@AuthenticationPrincipal Jwt jwt,@RequestBody PlaybackInput input) {
        if(input==null) throw new PlaybackProblem(400);
        var access=sessions.create(account(jwt),login(jwt),input.profileId(),input.movieId(),input.mode());
        return response(access,true);
    }
    @PostMapping("/{id}/renew")
    ResponseEntity<PlaybackResponse> renew(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id) { return response(sessions.renew(account(jwt),login(jwt),id),false); }
    @DeleteMapping("/{id}")
    ResponseEntity<Void> close(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID id) { sessions.close(account(jwt),login(jwt),id); return ResponseEntity.noContent().header("Cache-Control","no-store").build(); }
    private ResponseEntity<PlaybackResponse> response(SessionAccess access,boolean created) {
        var grant=access.grant();
        String path=grant.manifestUrl().substring(0,grant.manifestUrl().lastIndexOf('/')+1);
        String cookie=ResponseCookie.from("movie-viewer",grant.token()).httpOnly(true).secure(secure).sameSite("Strict").path(path).maxAge(120).build().toString();
        var builder=created?ResponseEntity.created(URI.create("/api/v1/playback/sessions/"+access.id())):ResponseEntity.ok();
        return builder.header("Cache-Control","no-store").header("Set-Cookie",cookie).body(new PlaybackResponse(access.id(),access.movie(),access.asset(),grant.manifestUrl(),grant.expiresAt(),access.writeEpoch(),access.mode()));
    }
    @ExceptionHandler(PlaybackProblem.class)
    void invalid(PlaybackProblem failure,HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,failure.status); }
    @ExceptionHandler(IdentityRuleViolation.class)
    void ownership(IdentityRuleViolation failure,HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,failure.reason()==IdentityRuleViolation.Reason.ACCOUNT_NOT_FOUND?401:404); }
    @ExceptionHandler(MediaDeliveryUnavailable.class)
    void unavailable(HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,503); }
    private static UUID account(Jwt jwt) { return UUID.fromString(jwt.getSubject()); }
    private static UUID login(Jwt jwt) { return UUID.fromString(jwt.getClaimAsString("sid")); }
}
record PlaybackInput(UUID profileId,UUID movieId,String mode) {
    PlaybackInput(UUID profileId,UUID movieId) { this(profileId,movieId,"FULL"); }
}
record PlaybackResponse(UUID id,UUID movieId,UUID assetId,String manifestUrl,Instant expiresAt,UUID writeEpoch,String mode) { }
