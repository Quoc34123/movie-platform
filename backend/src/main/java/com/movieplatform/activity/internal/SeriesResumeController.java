package com.movieplatform.activity.internal;

import com.movieplatform.catalog.CatalogContentNotFound;
import com.movieplatform.identity.IdentityRuleViolation;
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
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class SeriesResumeController {
    private final SeriesResumeStore resume;
    private final ApiErrorWriter errors;
    SeriesResumeController(SeriesResumeStore resume,ApiErrorWriter errors) { this.resume=resume; this.errors=errors; }
    @GetMapping("/api/v1/profiles/{profileId}/series/{seriesId}/resume")
    ResponseEntity<SeriesResume> read(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,@PathVariable UUID seriesId) {
        return ResponseEntity.ok().header("Cache-Control","no-store").body(resume.read(UUID.fromString(jwt.getSubject()),profileId,seriesId));
    }
    @ExceptionHandler(CatalogContentNotFound.class)
    void missing(HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,404); }
    @ExceptionHandler(IdentityRuleViolation.class)
    void ownership(IdentityRuleViolation failure,HttpServletRequest request,HttpServletResponse response) throws IOException {
        errors.write(request,response,failure.reason()==IdentityRuleViolation.Reason.ACCOUNT_NOT_FOUND?401:404);
    }
    @ExceptionHandler({DataAccessException.class,org.springframework.transaction.TransactionException.class})
    void unavailable(HttpServletRequest request,HttpServletResponse response) throws IOException { errors.write(request,response,503); }
}
