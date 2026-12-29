package com.movieplatform.catalog.internal;

import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;
import java.net.URI;
import java.util.UUID;

@RestController
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class CatalogTmdbSeriesController {
    private final CatalogTmdbSeriesClient client;
    private final CatalogTmdbSeriesImports imports;
    CatalogTmdbSeriesController(CatalogTmdbSeriesClient client,CatalogTmdbSeriesImports imports) {
        this.client=client; this.imports=imports;
    }
    @GetMapping("/api/v1/admin/tmdb/series")
    ResponseEntity<TmdbSearchResult> search(@RequestParam String q,@RequestParam(defaultValue="1") int page) {
        if(q==null || q.strip().length()<2 || q.codePointCount(0,q.length())>120
                || q.codePoints().anyMatch(Character::isISOControl) || page<1 || page>500) throw new CatalogProblem(400);
        return read(()->client.search(q,page));
    }
    @GetMapping("/api/v1/admin/tmdb/series/{tmdbId}")
    ResponseEntity<TmdbSeriesPreview> preview(@PathVariable int tmdbId) {
        valid(tmdbId);
        var preview=read(()->client.preview(tmdbId)).getBody();
        return ResponseEntity.ok().header("Cache-Control","no-store").body(new TmdbSeriesPreview(preview.series(),
                preview.seasons(),preview.specialsExcluded(),preview.importable(),imports.existing(tmdbId)));
    }
    @PostMapping("/api/v1/admin/tmdb/series/{tmdbId}/import")
    ResponseEntity<TmdbSeriesImportStatus> enqueue(@PathVariable int tmdbId) {
        valid(tmdbId);
        // Configuration checks are local; no provider request or long transaction on the API thread.
        read(()->{ client.validate(tmdbId); return true; });
        var status=imports.enqueue(tmdbId);
        return ResponseEntity.accepted().location(URI.create("/api/v1/admin/tmdb/series/imports/"+status.jobId()))
                .header("Cache-Control","no-store").body(status);
    }
    @GetMapping("/api/v1/admin/tmdb/series/imports/{jobId}")
    ResponseEntity<TmdbSeriesImportStatus> status(@PathVariable UUID jobId) {
        return ResponseEntity.ok().header("Cache-Control","no-store").body(imports.status(jobId));
    }
    private static void valid(int id) { if(id<=0) throw new CatalogProblem(400); }
    private <T> ResponseEntity<T> read(Upstream<T> work) {
        try { return ResponseEntity.ok().header("Cache-Control","no-store").body(work.get()); }
        catch(CatalogTmdbFailure failure) {
            if(Integer.valueOf(429).equals(failure.providerStatus())) throw new TmdbRateLimited(failure.retryAfter());
            throw new CatalogProblem(Integer.valueOf(404).equals(failure.providerStatus())?404:502);
        } catch(IllegalStateException missingConfiguration) { throw new CatalogProblem(503); }
        catch(IllegalArgumentException invalid) { throw new CatalogProblem(400); }
        catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); throw new CatalogProblem(502); }
        catch(IOException network) { throw new CatalogProblem(502); }
        catch(Exception unexpected) { throw new CatalogProblem(502); }
    }
    @FunctionalInterface private interface Upstream<T> { T get() throws Exception; }
}
