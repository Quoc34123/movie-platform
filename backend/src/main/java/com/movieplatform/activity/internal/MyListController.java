package com.movieplatform.activity.internal;

import com.movieplatform.identity.IdentityRuleViolation;
import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/profiles/{profileId}/my-list")
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class MyListController {
    private final MyListStore lists;
    private final ApiErrorWriter errors;
    MyListController(MyListStore lists,ApiErrorWriter errors) { this.lists=lists; this.errors=errors; }
    @GetMapping
    MyListPage page(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,
                   @RequestParam(defaultValue="20") int limit,@RequestParam(required=false) String before) {
        return lists.page(UUID.fromString(jwt.getSubject()),profileId,limit,before);
    }
    @PutMapping("/{movieId}")
    ResponseEntity<Void> save(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,@PathVariable UUID movieId) {
        lists.save(UUID.fromString(jwt.getSubject()),profileId,movieId);
        return ResponseEntity.noContent().build();
    }
    @DeleteMapping("/{movieId}")
    ResponseEntity<Void> remove(@AuthenticationPrincipal Jwt jwt,@PathVariable UUID profileId,@PathVariable UUID movieId) {
        lists.remove(UUID.fromString(jwt.getSubject()),profileId,movieId);
        return ResponseEntity.noContent().build();
    }
    @ExceptionHandler(MyListProblem.class)
    void invalid(MyListProblem failure,HttpServletRequest request,HttpServletResponse response) throws IOException {
        errors.write(request,response,failure.status);
    }
    @ExceptionHandler(IdentityRuleViolation.class)
    void ownership(IdentityRuleViolation failure,HttpServletRequest request,HttpServletResponse response) throws IOException {
        errors.write(request,response,failure.reason()==IdentityRuleViolation.Reason.ACCOUNT_NOT_FOUND?401:404);
    }
}
