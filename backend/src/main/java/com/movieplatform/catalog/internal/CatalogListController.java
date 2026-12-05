package com.movieplatform.catalog.internal;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.net.URI;
import java.util.UUID;

@RestController
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class CatalogListController {
    private final CatalogListStore lists;
    CatalogListController(CatalogListStore lists) { this.lists = lists; }

    @GetMapping("/api/v1/lists")
    ResponseEntity<CatalogListPage<CatalogListSummary>> publicLists(@RequestParam(defaultValue = "20") int limit,
                                                                       @RequestParam(required = false) UUID before) {
        return ResponseEntity.ok().header("Cache-Control", "public, max-age=60").body(lists.publicLists(limit, before));
    }

    @GetMapping("/api/v1/lists/{slug}")
    ResponseEntity<CatalogListPublic> publicList(@PathVariable String slug) {
        return ResponseEntity.ok().header("Cache-Control", "public, max-age=60").body(lists.publicList(slug));
    }

    @GetMapping("/api/v1/admin/lists")
    ResponseEntity<CatalogListPage<CatalogListAdmin>> adminLists(@RequestParam(defaultValue = "20") int limit,
                                                                    @RequestParam(required = false) UUID before) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(lists.adminLists(limit, before));
    }

    @GetMapping("/api/v1/admin/lists/{id}")
    ResponseEntity<CatalogListAdmin> adminList(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(lists.adminList(id));
    }

    @PostMapping("/api/v1/admin/lists")
    ResponseEntity<CatalogListAdmin> create(@RequestBody CatalogListInput input) {
        CatalogListAdmin created = lists.create(input);
        return ResponseEntity.created(URI.create("/api/v1/admin/lists/" + created.id()))
                .header("Cache-Control", "no-store").body(created);
    }

    @PutMapping("/api/v1/admin/lists/{id}")
    ResponseEntity<CatalogListAdmin> replace(@PathVariable UUID id, @RequestBody CatalogListInput input) {
        return ResponseEntity.ok().header("Cache-Control", "no-store").body(lists.replace(id, input));
    }

    @DeleteMapping("/api/v1/admin/lists/{id}")
    ResponseEntity<Void> delete(@PathVariable UUID id) {
        lists.delete(id);
        return ResponseEntity.noContent().header("Cache-Control", "no-store").build();
    }
}
