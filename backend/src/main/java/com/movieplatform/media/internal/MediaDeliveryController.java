package com.movieplatform.media.internal;

import com.movieplatform.shared.HttpSecurityPolicy;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.time.Instant;
import java.util.UUID;

@RestController
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class MediaDeliveryController {
    private final MediaDelivery delivery;
    private final MediaDeliveryStorage storage;
    private final boolean secure;
    MediaDeliveryController(MediaDelivery delivery,MediaDeliveryStorage storage,@Value("${movie.identity.cookie-secure:true}") boolean secure) {
        this.delivery=delivery; this.storage=storage; this.secure=secure;
    }
    @Bean HttpSecurityPolicy mediaDeliveryPolicy() {
        // These routes authenticate the gateway inside the controller, independently of Identity JWTs.
        return http->http.authorizeHttpRequests(auth->auth.requestMatchers(HttpMethod.GET,
                "/internal/media/authorize","/internal/media/content").permitAll());
    }
    @PostMapping("/api/v1/admin/media/assets/{id}/preview")
    ResponseEntity<PreviewResponse> preview(@PathVariable UUID id) {
        var preview=delivery.preview(id);
        String path=preview.manifestUrl().substring(0,preview.manifestUrl().lastIndexOf('/')+1);
        String cookie=ResponseCookie.from("movie-media",preview.grant().token()).httpOnly(true).secure(secure)
                .sameSite("Strict").path(path).maxAge(120).build().toString();
        return ResponseEntity.ok().header("Cache-Control","no-store").header("Set-Cookie",cookie)
                .body(new PreviewResponse(preview.manifestUrl(),preview.grant().expiresAt()));
    }
    @GetMapping("/internal/media/authorize")
    ResponseEntity<Void> authorize(HttpServletRequest request) {
        authorized(request);
        return ResponseEntity.noContent().header("Cache-Control","no-store").build();
    }
    @GetMapping("/internal/media/content")
    ResponseEntity<byte[]> content(HttpServletRequest request) {
        String key=authorized(request);
        byte[] bytes=storage.read(key);
        return ResponseEntity.ok().header("Cache-Control","public, max-age=600, immutable")
                .header("X-Content-Type-Options","nosniff")
                .header("Content-Type",key.endsWith(".ts")?"video/mp2t":"application/vnd.apple.mpegurl")
                .contentLength(bytes.length).body(bytes);
    }
    private String authorized(HttpServletRequest request) {
        return delivery.authorize(request.getHeader("X-Media-Edge"),request.getHeader("X-Media-Path"),request.getCookies());
    }
}

record PreviewResponse(String manifestUrl,Instant expiresAt) { }
