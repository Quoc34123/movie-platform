package com.movieplatform.activity.internal;

import com.movieplatform.catalog.PublishedMovie;
import com.movieplatform.catalog.PublishedMovies;
import com.movieplatform.identity.IdentityProfiles;
import com.movieplatform.identity.ProfileDeleted;
import com.movieplatform.playback.PlaybackProgressAccess;
import com.movieplatform.playback.PlaybackStarted;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import java.nio.charset.StandardCharsets;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@Transactional
class WatchProgressStore {
    private final JdbcTemplate jdbc;
    private final IdentityProfiles profiles;
    private final PublishedMovies movies;
    private final PlaybackProgressAccess playback;
    private final QualifiedViews views;
    WatchProgressStore(JdbcTemplate jdbc,IdentityProfiles profiles,PublishedMovies movies,PlaybackProgressAccess playback,QualifiedViews views) {
        this.jdbc=jdbc; this.profiles=profiles; this.movies=movies; this.playback=playback; this.views=views;
    }
    @EventListener
    @Transactional(propagation=Propagation.MANDATORY)
    public void started(PlaybackStarted event) {
        // Playback holds the owning account lock. Each start gets a new writer,
        // even if the same-device session UUID is reused.
        jdbc.update("""
            INSERT INTO activity_watch_progress(profile_id,movie_id,asset_id,manifest_key,session_id,write_epoch)
            VALUES (?,?,?,?,?,?) ON CONFLICT (profile_id,movie_id) DO UPDATE SET
            position_seconds=CASE WHEN activity_watch_progress.asset_id=excluded.asset_id AND activity_watch_progress.manifest_key=excluded.manifest_key THEN activity_watch_progress.position_seconds ELSE 0 END,
            duration_seconds=CASE WHEN activity_watch_progress.asset_id=excluded.asset_id AND activity_watch_progress.manifest_key=excluded.manifest_key THEN activity_watch_progress.duration_seconds ELSE 0 END,
            completed=CASE WHEN activity_watch_progress.asset_id=excluded.asset_id AND activity_watch_progress.manifest_key=excluded.manifest_key THEN activity_watch_progress.completed ELSE false END,
            updated_at=CASE WHEN activity_watch_progress.asset_id=excluded.asset_id AND activity_watch_progress.manifest_key=excluded.manifest_key THEN activity_watch_progress.updated_at ELSE clock_timestamp() END,
            asset_id=excluded.asset_id,manifest_key=excluded.manifest_key,session_id=excluded.session_id,write_epoch=excluded.write_epoch,last_sequence=0
            """,event.profileId(),event.movieId(),event.assetId(),event.manifestKey(),event.sessionId(),event.writeEpoch());
        jdbc.update("""
            UPDATE activity_watch_progress SET view_position_seconds=position_seconds,view_observed_at=clock_timestamp(),
                view_seconds=0,view_day=(clock_timestamp() AT TIME ZONE 'UTC')::date,view_recorded=false
            WHERE profile_id=? AND movie_id=?
            """,event.profileId(),event.movieId());
    }
    WatchProgress read(UUID account,UUID profile,UUID movie) {
        profiles.lockOwned(account,profile);
        if(movies.findPublished(List.of(movie)).isEmpty()) throw new WatchProgressProblem(404);
        return jdbc.query("SELECT * FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",WatchProgressStore::row,profile,movie)
                .stream().findFirst().orElseThrow(()->new WatchProgressProblem(404));
    }
    void save(UUID account,UUID login,UUID profile,UUID movie,ProgressInput input) {
        if(input==null) throw new WatchProgressProblem(400);
        long sequence;
        try { sequence=input.sequence()==null?0:input.sequence().longValueExact(); }
        catch(ArithmeticException invalid) { throw new WatchProgressProblem(400); }
        if(input.sessionId()==null || input.writeEpoch()==null || sequence<1 || sequence>2147483647L
                || input.positionSeconds()==null || input.durationSeconds()==null || !Double.isFinite(input.positionSeconds()) || !Double.isFinite(input.durationSeconds())
                || input.durationSeconds()<=0 || input.durationSeconds()>86400 || input.positionSeconds()<0 || input.positionSeconds()>input.durationSeconds()) throw new WatchProgressProblem(400);
        profiles.lockOwned(account,profile);
        var source=playback.authorize(account,login,input.sessionId(),profile,movie);
        var binding=jdbc.query("SELECT asset_id,manifest_key,session_id,write_epoch FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",
                (rs,n)->rs.getObject("asset_id",UUID.class).equals(source.assetId()) && rs.getString("manifest_key").equals(source.manifestKey())
                        && rs.getObject("session_id",UUID.class).equals(input.sessionId()) && rs.getObject("write_epoch",UUID.class).equals(input.writeEpoch()),profile,movie);
        if(binding.isEmpty() || !binding.getFirst()) throw new WatchProgressProblem(409);
        int accepted=jdbc.update("""
            UPDATE activity_watch_progress SET position_seconds=?,duration_seconds=?,completed=?,last_sequence=?,updated_at=clock_timestamp(),continue_hidden=false
            WHERE profile_id=? AND movie_id=? AND write_epoch=? AND last_sequence<?
            """,input.positionSeconds(),input.durationSeconds(),input.positionSeconds()>=input.durationSeconds()*0.95,sequence,profile,movie,input.writeEpoch(),sequence);
        if(accepted==1) views.accepted(profile,movie);
    }
    ContinuePage page(UUID account,UUID profile,int limit,String before) {
        return page(account,profile,limit,before,false);
    }
    ContinuePage history(UUID account,UUID profile,int limit,String before) {
        return page(account,profile,limit,before,true);
    }
    void hide(UUID account,UUID profile,UUID movie) {
        profiles.lockOwned(account,profile);
        jdbc.update("UPDATE activity_watch_progress SET continue_hidden=true WHERE profile_id=? AND movie_id=?",profile,movie);
    }
    void removeHistory(UUID account,UUID profile,UUID movie) {
        profiles.lockOwned(account,profile);
        jdbc.update("DELETE FROM activity_watch_progress WHERE profile_id=? AND movie_id=?",profile,movie);
    }
    void clearHistory(UUID account,UUID profile) {
        profiles.lockOwned(account,profile);
        jdbc.update("DELETE FROM activity_watch_progress WHERE profile_id=?",profile);
    }
    private ContinuePage page(UUID account,UUID profile,int limit,String before,boolean history) {
        profiles.lockOwned(account,profile);
        if(limit<1 || limit>50) throw new WatchProgressProblem(400);
        var cursor=decode(before);
        String base="SELECT * FROM activity_watch_progress WHERE profile_id=? AND position_seconds>0"
                +(history?"":" AND NOT completed AND NOT continue_hidden");
        List<WatchProgress> rows=cursor==null
                ?jdbc.query(base+" ORDER BY updated_at DESC,movie_id DESC LIMIT ?",WatchProgressStore::row,profile,limit+1)
                :jdbc.query(base+" AND (updated_at,movie_id)<(?,?) ORDER BY updated_at DESC,movie_id DESC LIMIT ?",WatchProgressStore::row,profile,Timestamp.from(cursor.at()),cursor.movie(),limit+1);
        boolean more=rows.size()>limit;
        if(more) rows=rows.subList(0,limit);
        var published=movies.findPublished(rows.stream().map(WatchProgress::movieId).toList()).stream().collect(Collectors.toMap(PublishedMovie::id,value->value));
        var items=rows.stream().filter(row->published.containsKey(row.movieId())).map(row->{
            var movie=published.get(row.movieId());
            return new ContinueMovie(row.movieId(),movie.title(),movie.releaseYear(),row.positionSeconds(),row.durationSeconds(),row.updatedAt());
        }).toList();
        return new ContinuePage(items,more?encode(rows.getLast()):null);
    }
    @EventListener
    @Transactional(propagation=Propagation.MANDATORY)
    public void deleted(ProfileDeleted event) { jdbc.update("DELETE FROM activity_watch_progress WHERE profile_id=?",event.profileId()); }
    private static WatchProgress row(ResultSet rs,int n) throws SQLException {
        return new WatchProgress(rs.getObject("movie_id",UUID.class),rs.getObject("session_id",UUID.class),rs.getObject("write_epoch",UUID.class),rs.getDouble("position_seconds"),rs.getDouble("duration_seconds"),rs.getBoolean("completed"),rs.getTimestamp("updated_at").toInstant());
    }
    private static String encode(WatchProgress row) { return Base64.getUrlEncoder().withoutPadding().encodeToString((row.updatedAt()+"|"+row.movieId()).getBytes(StandardCharsets.UTF_8)); }
    private static ProgressCursor decode(String value) {
        if(value==null) return null;
        if(value.isBlank() || value.length()>160) throw new WatchProgressProblem(400);
        try {
            String[] parts=new String(Base64.getUrlDecoder().decode(value),StandardCharsets.UTF_8).split("\\|",-1);
            if(parts.length!=2) throw new IllegalArgumentException();
            Instant at=Instant.parse(parts[0]);
            if(at.isBefore(Instant.parse("0001-01-01T00:00:00Z")) || at.isAfter(Instant.parse("9999-12-31T23:59:59Z"))) throw new IllegalArgumentException();
            return new ProgressCursor(at,UUID.fromString(parts[1]));
        } catch(RuntimeException invalid) { throw new WatchProgressProblem(400); }
    }
}
record ProgressInput(UUID sessionId,UUID writeEpoch,BigDecimal sequence,Double positionSeconds,Double durationSeconds) { }
record WatchProgress(UUID movieId,UUID sessionId,UUID writeEpoch,double positionSeconds,double durationSeconds,boolean completed,Instant updatedAt) { }
record ContinueMovie(UUID movieId,String title,Integer releaseYear,double positionSeconds,double durationSeconds,Instant updatedAt) { }
record ContinuePage(List<ContinueMovie> items,String nextCursor) { }
record ProgressCursor(Instant at,UUID movie) { }
class WatchProgressProblem extends RuntimeException {
    final int status;
    WatchProgressProblem(int status) { this.status=status; }
}
