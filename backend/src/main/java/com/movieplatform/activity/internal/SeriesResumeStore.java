package com.movieplatform.activity.internal;

import com.movieplatform.catalog.SeriesEpisodes;
import com.movieplatform.identity.IdentityProfiles;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.util.*;

@Service
class SeriesResumeStore {
    private final JdbcTemplate jdbc;
    private final IdentityProfiles profiles;
    private final SeriesEpisodes series;
    SeriesResumeStore(JdbcTemplate jdbc, IdentityProfiles profiles, SeriesEpisodes series) {
        this.jdbc=jdbc; this.profiles=profiles; this.series=series;
    }
    @Transactional
    SeriesResume read(UUID account, UUID profile, UUID seriesId) {
        profiles.lockOwned(account,profile);
        var episodes=series.episodes(seriesId);
        if(episodes.isEmpty()) return new SeriesResume(seriesId,null,0,List.of());
        var args=new ArrayList<Object>(); args.add(profile);
        episodes.forEach(episode->args.add(episode.id()));
        String placeholders=String.join(",",Collections.nCopies(episodes.size(),"?"));
        var rows=jdbc.query("SELECT movie_id,position_seconds,duration_seconds,completed,updated_at FROM activity_watch_progress WHERE profile_id=? AND movie_id IN ("+placeholders+")",
            (rs,n)->new SavedEpisode(new EpisodeProgress(rs.getObject("movie_id",UUID.class),rs.getDouble("position_seconds"),rs.getDouble("duration_seconds"),rs.getBoolean("completed")),rs.getTimestamp("updated_at").toInstant()),args.toArray());
        var byId=new HashMap<UUID,EpisodeProgress>();
        rows.forEach(row->byId.put(row.progress().episodeId(),row.progress()));
        var progress=episodes.stream().map(episode->byId.get(episode.id())).filter(Objects::nonNull).toList();
        var latest=rows.stream().max(Comparator.comparing(SavedEpisode::updatedAt).thenComparing(row->row.progress().episodeId()));
        if(latest.isEmpty()) return new SeriesResume(seriesId,episodes.getFirst().id(),0,progress);
        var saved=latest.get().progress();
        if(!saved.completed()) return new SeriesResume(seriesId,saved.episodeId(),saved.positionSeconds(),progress);
        for(int i=0;i<episodes.size();i++) if(episodes.get(i).id().equals(saved.episodeId())) {
            return new SeriesResume(seriesId,episodes.get(Math.min(i+1,episodes.size()-1)).id(),0,progress);
        }
        return new SeriesResume(seriesId,episodes.getFirst().id(),0,progress);
    }
    private record SavedEpisode(EpisodeProgress progress, Instant updatedAt) { }
}
record EpisodeProgress(UUID episodeId, double positionSeconds, double durationSeconds, boolean completed) { }
record SeriesResume(UUID seriesId, UUID episodeId, double positionSeconds, List<EpisodeProgress> progress) { }
