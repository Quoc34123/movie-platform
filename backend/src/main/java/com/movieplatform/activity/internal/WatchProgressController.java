package com.movieplatform.activity.internal;

import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.playback.PlaybackProgressDenied;
import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/profiles/{profileId}")
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class WatchProgressController {
    private final WatchProgressStore progress;
    private final ApiErrorWriter errors;
    WatchProgressController(WatchProgressStore progress,ApiErrorWriter errors) { this.progress=progress; this.errors=errors; }
    @GetMapping("/watch-progress/{movieId}")
    WatchProgress read(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,@PathVariable UUID movieId) { return progress.read(account(jwt),profileId,movieId); }
    @PutMapping("/watch-progress/{movieId}")
    ResponseEntity<Void> save(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,@PathVariable UUID movieId,@RequestBody ProgressInput input) {
        progress.save(account(jwt),UUID.fromString(jwt.getClaimAsString("sid")),profileId,movieId,input);
        return ResponseEntity.noContent().build();
    }
    @GetMapping("/continue-watching")
    ContinuePage page(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,@RequestParam(defaultValue="20") int limit,@RequestParam(required=false) String before) { return progress.page(account(jwt),profileId,limit,before); }
    @GetMapping("/watch-history")
    ContinuePage history(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,@RequestParam(defaultValue="20") int limit,@RequestParam(required=false) String before) { return progress.history(account(jwt),profileId,limit,before); }
    @DeleteMapping("/continue-watching/{movieId}")
    ResponseEntity<Void> hide(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,@PathVariable UUID movieId) {
        progress.hide(account(jwt),profileId,movieId); return ResponseEntity.noContent().build();
    }
    @DeleteMapping("/watch-history/{movieId}")
    ResponseEntity<Void> remove(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,@PathVariable UUID movieId) {
        progress.removeHistory(account(jwt),profileId,movieId); return ResponseEntity.noContent().build();
    }
    @DeleteMapping("/watch-history")
    ResponseEntity<Void> clear(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId) {
        progress.clearHistory(account(jwt),profileId); return ResponseEntity.noContent().build();
    }
    @ExceptionHandler(WatchProgressProblem.class)
    void invalid(WatchProgressProblem failure,HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,failure.status); }
    @ExceptionHandler(PlaybackProgressDenied.class)
    void denied(PlaybackProgressDenied failure,HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,failure.status()); }
    @ExceptionHandler(IdentityRuleViolation.class)
    void ownership(IdentityRuleViolation failure,HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,failure.reason()==IdentityRuleViolation.Reason.ACCOUNT_NOT_FOUND?401:404); }
    @ExceptionHandler({DataAccessException.class,org.springframework.transaction.TransactionException.class})
    void unavailable(HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,503); }
    private static UUID account(Jwt jwt) { return UUID.fromString(jwt.getSubject()); }
}
