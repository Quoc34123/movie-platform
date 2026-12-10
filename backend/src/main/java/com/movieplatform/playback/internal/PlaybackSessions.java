package com.movieplatform.playback.internal;

import com.movieplatform.billing.BillingEntitlements;
import com.movieplatform.catalog.PublishedMovies;
import com.movieplatform.identity.*;
import com.movieplatform.media.*;
import com.movieplatform.playback.*;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

@Service
@Transactional
class PlaybackSessions implements MediaAccessPolicy, PlaybackProgressAccess {
    private final JdbcTemplate jdbc;
    private final IdentityProfiles profiles;
    private final VerifiedAccounts accounts;
    private final LiveSessions logins;
    private final BillingEntitlements billing;
    private final PublishedMovies movies;
    private final MediaLibrary media;
    private final MediaPlaybackDelivery delivery;
    private final ApplicationEventPublisher events;
    PlaybackSessions(JdbcTemplate jdbc,IdentityProfiles profiles,VerifiedAccounts accounts,LiveSessions logins,
                     BillingEntitlements billing,PublishedMovies movies,MediaLibrary media,MediaPlaybackDelivery delivery,ApplicationEventPublisher events) {
        this.jdbc=jdbc; this.profiles=profiles; this.accounts=accounts; this.logins=logins;
        this.billing=billing; this.movies=movies; this.media=media; this.delivery=delivery;
        this.events=events;
    }
    SessionAccess create(UUID account,UUID login,UUID profile,UUID movie) {
        if(profile==null || movie==null) throw new PlaybackProblem(400);
        gates(account,login,profile,movie);
        var asset=media.findLatestFullMovie(movie).orElseThrow(()->new PlaybackProblem(404));
        var previous=jdbc.query("SELECT *,NOT closed AND expires_at>clock_timestamp() AS active FROM playback_sessions WHERE account_id=? AND identity_session_id=?",PlaybackSessions::row,account,login);
        UUID id=previous.stream().filter(p->p.active() && p.profile().equals(profile) && p.movie().equals(movie) && p.asset().equals(asset.assetId())).map(SessionRow::id).findFirst().orElseGet(UUID::randomUUID);
        jdbc.update("DELETE FROM playback_sessions WHERE account_id=? AND (identity_session_id=? OR closed OR expires_at<=clock_timestamp())",account,login);
        if(jdbc.queryForObject("SELECT count(*) FROM playback_sessions WHERE account_id=? AND NOT closed AND expires_at>clock_timestamp()",Integer.class,account)>=2) throw new PlaybackProblem(409);
        Instant expiry=nextExpiry();
        jdbc.update("INSERT INTO playback_sessions(id,account_id,identity_session_id,profile_id,movie_id,asset_id,expires_at) VALUES (?,?,?,?,?,?,?)",id,account,login,profile,movie,asset.assetId(),Timestamp.from(expiry));
        var access=access(id,movie,asset.assetId(),expiry);
        UUID writeEpoch=UUID.randomUUID();
        events.publishEvent(new PlaybackStarted(id,profile,movie,asset.assetId(),asset.manifestKey(),writeEpoch));
        return new SessionAccess(id,movie,asset.assetId(),access.grant(),writeEpoch);
    }
    SessionAccess renew(UUID account,UUID login,UUID id) {
        var initial=owned(account,login,id);
        gates(account,login,initial.profile(),initial.movie());
        var current=owned(account,login,id); // Recheck wall-clock expiry after any account lock wait.
        var asset=media.findPlayable(current.asset()).filter(a->a.movieId().equals(current.movie())).orElseThrow(()->new PlaybackProblem(404));
        Instant expiry=nextExpiry();
        int changed=jdbc.update("UPDATE playback_sessions SET expires_at=? WHERE id=? AND NOT closed AND expires_at>clock_timestamp()",Timestamp.from(expiry),id);
        if(changed!=1) throw new PlaybackProblem(404);
        return access(id,current.movie(),asset.assetId(),expiry);
    }
    void close(UUID account,UUID login,UUID id) {
        var rows=jdbc.query("SELECT *,NOT closed AND expires_at>clock_timestamp() AS active FROM playback_sessions WHERE id=? AND account_id=? AND identity_session_id=?",PlaybackSessions::row,id,account,login);
        if(rows.isEmpty()) return;
        try { profiles.lockOwned(account,rows.getFirst().profile()); }
        catch(IdentityRuleViolation absent) { return; }
        jdbc.update("UPDATE playback_sessions SET closed=true WHERE id=? AND account_id=? AND identity_session_id=?",id,account,login);
    }
    @Override
    @Transactional(propagation=Propagation.MANDATORY)
    public ProgressSource authorize(UUID account,UUID login,UUID id,UUID profile,UUID movie) {
        try {
            var initial=owned(account,login,id);
            if(!initial.profile().equals(profile) || !initial.movie().equals(movie)) throw new PlaybackProblem(404);
            gates(account,login,profile,movie);
            var current=owned(account,login,id);
            var asset=media.findPlayable(current.asset()).filter(a->a.movieId().equals(movie)).orElseThrow(()->new PlaybackProblem(404));
            return new ProgressSource(asset.assetId(),asset.manifestKey());
        } catch(PlaybackProblem denied) { throw new PlaybackProgressDenied(denied.status); }
    }
    @Override public boolean permits(UUID id,UUID asset) {
        var rows=active(id,asset);
        if(rows.isEmpty()) return false;
        var session=rows.getFirst();
        try {
            profiles.lockOwned(session.account(),session.profile());
            if(active(id,asset).isEmpty()) return false;
            return logins.isActive(session.account(),session.login()) && accounts.isVerified(session.account())
                    && billing.hasPremium(session.account()) && !movies.findPublished(List.of(session.movie())).isEmpty();
        } catch(IdentityRuleViolation absent) { return false; }
    }
    @EventListener
    @Transactional(propagation=Propagation.MANDATORY)
    public void profileDeleted(ProfileDeleted event) { jdbc.update("DELETE FROM playback_sessions WHERE profile_id=?",event.profileId()); }
    private void gates(UUID account,UUID login,UUID profile,UUID movie) {
        profiles.lockOwned(account,profile);
        if(!logins.isActive(account,login) || !accounts.isVerified(account) || !billing.hasPremium(account)) throw new PlaybackProblem(403);
        if(movies.findPublished(List.of(movie)).isEmpty()) throw new PlaybackProblem(404);
    }
    private SessionRow owned(UUID account,UUID login,UUID id) {
        return jdbc.query("SELECT *,true AS active FROM playback_sessions WHERE id=? AND account_id=? AND identity_session_id=? AND NOT closed AND expires_at>clock_timestamp()",PlaybackSessions::row,id,account,login).stream().findFirst().orElseThrow(()->new PlaybackProblem(404));
    }
    private List<SessionRow> active(UUID id,UUID asset) {
        return jdbc.query("SELECT *,true AS active FROM playback_sessions WHERE id=? AND asset_id=? AND NOT closed AND expires_at>clock_timestamp()",PlaybackSessions::row,id,asset);
    }
    private Instant nextExpiry() { return jdbc.queryForObject("SELECT clock_timestamp()+INTERVAL '120 seconds'",(rs,n)->rs.getTimestamp(1).toInstant()); }
    private SessionAccess access(UUID id,UUID movie,UUID asset,Instant expires) {
        var grant=delivery.issueViewer(asset,id,expires).orElseThrow(()->new PlaybackProblem(404));
        return new SessionAccess(id,movie,asset,grant,null);
    }
    private static SessionRow row(ResultSet rs,int n) throws SQLException {
        return new SessionRow(rs.getObject("id",UUID.class),rs.getObject("account_id",UUID.class),rs.getObject("identity_session_id",UUID.class),rs.getObject("profile_id",UUID.class),rs.getObject("movie_id",UUID.class),rs.getObject("asset_id",UUID.class),rs.getBoolean("active"));
    }
}
record SessionRow(UUID id,UUID account,UUID login,UUID profile,UUID movie,UUID asset,boolean active) { }
record SessionAccess(UUID id,UUID movie,UUID asset,MediaPlaybackGrant grant,UUID writeEpoch) {
    @Override public String toString() { return "SessionAccess[redacted]"; }
}
class PlaybackProblem extends RuntimeException {
    final int status;
    PlaybackProblem(int status) { this.status=status; }
}
