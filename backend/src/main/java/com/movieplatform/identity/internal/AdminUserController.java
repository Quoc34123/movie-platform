package com.movieplatform.identity.internal;

import com.movieplatform.shared.ApiErrorWriter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.io.IOException;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/admin/users")
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class AdminUserController {
    private final AdminUserReads users;
    private final ApiErrorWriter errors;

    AdminUserController(AdminUserReads users, ApiErrorWriter errors) { this.users = users; this.errors = errors; }

    @GetMapping
    ResponseEntity<AdminUserPage> list(@RequestParam(defaultValue = "20") int limit,
            @RequestParam(required = false) UUID before, @RequestParam(required = false) String q,
            @RequestParam(required = false) String role, @RequestParam(required = false) String verified) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(users.list(limit, before, q, role, verified));
    }

    @GetMapping("/{id}")
    ResponseEntity<AdminUserDetail> detail(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(users.detail(id));
    }

    @ExceptionHandler(AuthFailure.class)
    void failure(AuthFailure failure, HttpServletRequest request, HttpServletResponse response) throws IOException {
        errors.write(request, response, failure.status());
    }
}
