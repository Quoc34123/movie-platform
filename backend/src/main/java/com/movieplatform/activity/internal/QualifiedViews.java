package com.movieplatform.activity.internal;

import com.movieplatform.catalog.CatalogContentDeletionRequested;
import com.movieplatform.catalog.RankingCatalog;
import com.movieplatform.identity.ProfileDeleted;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

@Service
@Transactional(propagation=Propagation.MANDATORY)
class QualifiedViews {
    private final JdbcTemplate jdbc;
    private final RankingCatalog catalog;
    QualifiedViews(JdbcTemplate jdbc,RankingCatalog catalog) { this.jdbc=jdbc; this.catalog=catalog; }

    /** Called only after an authorized FULL progress update wins its epoch/sequence check. */
    void accepted(UUID profile,UUID movie) {
        var rows=jdbc.query("""
            SELECT position_seconds,view_position_seconds,view_observed_at,view_seconds,view_day,view_recorded,
                   clock_timestamp() AS observed_now FROM activity_watch_progress
            WHERE profile_id=? AND movie_id=? FOR UPDATE
            """,(rs,n)->new ObservationInput(rs.getDouble("position_seconds"),rs.getTimestamp("observed_now").toInstant(),
                new ViewObservation(rs.getDouble("view_position_seconds"),rs.getTimestamp("view_observed_at").toInstant(),
                    rs.getDouble("view_seconds"),rs.getObject("view_day",LocalDate.class),rs.getBoolean("view_recorded"))),profile,movie);
        if(rows.isEmpty()) return;
        var input=rows.getFirst();
        var next=input.previous().advance(input.position(),input.now());
        boolean recorded=next.recorded();
        if(!recorded && next.seconds()>=30) {
            var title=catalog.rankingTitle(movie);
            if(title.isPresent()) {
                jdbc.update("INSERT INTO activity_qualified_views(profile_id,title_id,view_day) VALUES (?,?,?) ON CONFLICT DO NOTHING",profile,title.get(),next.day());
                recorded=true;
            }
        }
        jdbc.update("""
            UPDATE activity_watch_progress SET view_position_seconds=?,view_observed_at=?,view_seconds=?,view_day=?,view_recorded=?
            WHERE profile_id=? AND movie_id=?
            """,next.position(),Timestamp.from(next.observedAt()),next.seconds(),next.day(),recorded,profile,movie);
    }
    @EventListener public void deleted(ProfileDeleted event) {
        jdbc.update("DELETE FROM activity_qualified_views WHERE profile_id=?",event.profileId());
    }
    @EventListener public void deleted(CatalogContentDeletionRequested event) {
        jdbc.update("DELETE FROM activity_qualified_views WHERE title_id=?",event.movieId());
    }
    private record ObservationInput(double position,Instant now,ViewObservation previous) { }
}
