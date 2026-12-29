package com.movieplatform.media.internal;

import com.movieplatform.catalog.CatalogContentDeletionRequested;
import com.movieplatform.catalog.CatalogDeletionBlocked;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Keep source cleanup and its retry tombstones reachable until deletion is safe. */
@Component
class MediaCatalogDeletion {
    private final JdbcTemplate jdbc;
    MediaCatalogDeletion(JdbcTemplate jdbc) { this.jdbc=jdbc; }
    @EventListener
    @Transactional(propagation=Propagation.MANDATORY)
    public void requested(CatalogContentDeletionRequested event) {
        if(Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM media_assets WHERE movie_id=? AND (state<>'deleted' OR cleanup_completed_at IS NULL))",Boolean.class,event.movieId())))
            throw new CatalogDeletionBlocked();
    }
}
