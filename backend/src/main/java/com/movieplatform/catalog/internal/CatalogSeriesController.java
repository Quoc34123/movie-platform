package com.movieplatform.catalog.internal;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.net.URI;
import java.util.UUID;

@RestController
@ConditionalOnWebApplication(type=ConditionalOnWebApplication.Type.SERVLET)
class CatalogSeriesController {
    private final CatalogSeriesStore store;
    private final CatalogPublicCache cache;
    CatalogSeriesController(CatalogSeriesStore store,CatalogPublicCache cache) {this.store=store;this.cache=cache;}
    @GetMapping("/api/v1/movies/{id}/seasons")
    ResponseEntity<SeriesHierarchy> publicSeasons(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control","public, max-age=60").body(cache.read("seasons:"+id,SeriesHierarchy.class,()->store.hierarchy(id,true)));
    }
    @GetMapping("/api/v1/movies/{id}/episode-context")
    ResponseEntity<EpisodeContext> context(@PathVariable UUID id) {
        return ResponseEntity.ok().header("Cache-Control","public, max-age=60").body(cache.read("episode-context:"+id,EpisodeContext.class,()->store.context(id)));
    }
    @GetMapping("/api/v1/admin/movies/{id}/seasons")
    ResponseEntity<SeriesHierarchy> adminSeasons(@PathVariable UUID id) {return privateResponse(store.hierarchy(id,false));}
    @GetMapping("/api/v1/admin/movies/{id}/episode-context")
    ResponseEntity<EpisodeContext> adminContext(@PathVariable UUID id) {return privateResponse(store.context(id,false));}
    @PostMapping("/api/v1/admin/movies/{id}/seasons")
    ResponseEntity<CatalogSeason> createSeason(@PathVariable UUID id,@RequestBody SeasonInput input) {
        CatalogSeason season=store.createSeason(id,input);
        return ResponseEntity.created(URI.create("/api/v1/admin/seasons/"+season.id())).header("Cache-Control","no-store").body(season);
    }
    @PutMapping("/api/v1/admin/seasons/{id}")
    ResponseEntity<CatalogSeason> replaceSeason(@PathVariable UUID id,@RequestBody SeasonInput input) {return privateResponse(store.replaceSeason(id,input));}
    @DeleteMapping("/api/v1/admin/seasons/{id}")
    ResponseEntity<Void> deleteSeason(@PathVariable UUID id) {store.deleteSeason(id);return ResponseEntity.noContent().header("Cache-Control","no-store").build();}
    @PostMapping("/api/v1/admin/seasons/{id}/episodes")
    ResponseEntity<CatalogEpisode> createEpisode(@PathVariable UUID id,@RequestBody EpisodeInput input) {
        CatalogEpisode episode=store.createEpisode(id,input);
        return ResponseEntity.created(URI.create("/api/v1/admin/episodes/"+episode.id())).header("Cache-Control","no-store").body(episode);
    }
    @PutMapping("/api/v1/admin/episodes/{id}")
    ResponseEntity<CatalogEpisode> replaceEpisode(@PathVariable UUID id,@RequestBody EpisodeInput input) {return privateResponse(store.replaceEpisode(id,input));}
    @DeleteMapping("/api/v1/admin/episodes/{id}")
    ResponseEntity<Void> deleteEpisode(@PathVariable UUID id) {store.deleteEpisode(id);return ResponseEntity.noContent().header("Cache-Control","no-store").build();}
    private static <T> ResponseEntity<T> privateResponse(T body) {return ResponseEntity.ok().header("Cache-Control","no-store").body(body);}
}
