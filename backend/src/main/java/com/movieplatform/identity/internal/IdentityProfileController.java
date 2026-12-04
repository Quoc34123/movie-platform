package com.movieplatform.identity.internal;

import com.movieplatform.identity.IdentityProfiles;
import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.identity.Profile;
import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.net.URI;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/profiles")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class IdentityProfileController {
    private final IdentityProfiles profiles;
    private final ApiErrorWriter errors;

    IdentityProfileController(IdentityProfiles profiles, ApiErrorWriter errors) {
        this.profiles = profiles;
        this.errors = errors;
    }

    @GetMapping
    List<Profile> list(@AuthenticationPrincipal Jwt jwt) {
        return profiles.list(accountId(jwt));
    }

    @PostMapping
    ResponseEntity<Profile> create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ProfileName input) {
        Profile created = profiles.create(accountId(jwt), input.name());
        return ResponseEntity.created(URI.create("/api/v1/profiles/" + created.id())).body(created);
    }

    @PatchMapping("/{profileId}")
    Profile rename(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID profileId,
                   @Valid @RequestBody ProfileName input) {
        return profiles.rename(accountId(jwt), profileId, input.name());
    }

    @DeleteMapping("/{profileId}")
    ResponseEntity<Void> delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID profileId) {
        profiles.delete(accountId(jwt), profileId);
        return ResponseEntity.noContent().build();
    }

    @ExceptionHandler(IdentityRuleViolation.class)
    void invalid(IdentityRuleViolation failure, HttpServletRequest request, HttpServletResponse response) throws IOException {
        int status = switch (failure.reason()) {
            case PROFILE_NOT_FOUND -> 404;
            case ACCOUNT_NOT_FOUND -> 401;
            default -> 400;
        };
        errors.write(request, response, status);
    }

    private static UUID accountId(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }

    record ProfileName(@Size(max = 200) String name) { }
}
