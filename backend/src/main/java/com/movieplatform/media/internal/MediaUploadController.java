package com.movieplatform.media.internal;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.util.UUID;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class MediaUploadController {
    private final MediaUploads uploads;
    MediaUploadController(MediaUploads uploads) { this.uploads = uploads; }

    @PostMapping("/api/v1/admin/media/uploads")
    ResponseEntity<UploadGrant> create(@AuthenticationPrincipal Jwt jwt, @RequestBody UploadInput input) {
        var grant = uploads.create(UUID.fromString(jwt.getSubject()), input);
        return ResponseEntity.created(URI.create("/api/v1/admin/media/assets/" + grant.asset().id()))
                .header("Cache-Control", "no-store").body(grant);
    }

    @PostMapping("/api/v1/admin/media/uploads/multipart")
    ResponseEntity<MultipartGrant> createMultipart(@AuthenticationPrincipal Jwt jwt,@RequestBody MultipartInput input) {
        var grant=uploads.createMultipart(UUID.fromString(jwt.getSubject()),input);
        return ResponseEntity.created(URI.create("/api/v1/admin/media/assets/"+grant.asset().id())).header("Cache-Control","no-store").body(grant);
    }
    @PostMapping("/api/v1/admin/media/assets/{id}/multipart")
    ResponseEntity<MultipartGrant> refreshMultipart(@PathVariable UUID id,@RequestBody MultipartFingerprint input) {
        return ResponseEntity.ok().header("Cache-Control","no-store").body(uploads.refreshMultipart(id,input));
    }
    @PostMapping("/api/v1/admin/media/assets/{id}/multipart/complete")
    ResponseEntity<MediaAsset> completeMultipart(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control","no-store").body(uploads.completeMultipart(id));
    }

    @GetMapping("/api/v1/admin/media/assets")
    ResponseEntity<MediaAssetPage> list(@RequestParam(defaultValue="20") int limit,
            @RequestParam(required=false) UUID before, @RequestParam(required=false) String kind,
            @RequestParam(required=false) String state, @RequestParam(required=false) UUID movieId,
            @RequestParam(required=false) String q) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(uploads.list(limit,before,kind,state,movieId,q));
    }

    @GetMapping("/api/v1/admin/media/assets/{id}")
    ResponseEntity<MediaAsset> asset(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(uploads.asset(id));
    }

    @PostMapping("/api/v1/admin/media/assets/{id}/complete")
    ResponseEntity<MediaAsset> complete(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(uploads.complete(id));
    }

    @DeleteMapping("/api/v1/admin/media/assets/{id}")
    ResponseEntity<MediaAsset> delete(@PathVariable UUID id) {
        return ResponseEntity.accepted().header("Cache-Control", "no-store").body(uploads.requestDeletion(id));
    }
}
