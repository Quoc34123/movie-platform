package com.movieplatform.activity.internal;

import com.movieplatform.catalog.PublishedMovies;
import com.movieplatform.identity.IdentityProfiles;
import com.movieplatform.identity.ProfileDeleted;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

@Service
@Transactional
class MyListStore {
    private final JdbcTemplate jdbc;
    private final IdentityProfiles profiles;
    private final PublishedMovies movies;
    MyListStore(JdbcTemplate jdbc,IdentityProfiles profiles,PublishedMovies movies) {
        this.jdbc=jdbc; this.profiles=profiles; this.movies=movies;
    }
    MyListPage page(UUID account,UUID profile,int limit,String before) {
        profiles.lockOwned(account,profile);
        if(limit<1 || limit>50) throw new MyListProblem(400);
        var cursor=decode(before);
        List<SavedRow> rows=cursor==null
                ? jdbc.query("SELECT movie_id,saved_at FROM activity_my_list WHERE profile_id=? ORDER BY saved_at DESC,movie_id DESC LIMIT ?",
                    (rs,n)->new SavedRow(rs.getObject("movie_id",UUID.class),rs.getTimestamp("saved_at").toInstant()),profile,limit+1)
                : jdbc.query("SELECT movie_id,saved_at FROM activity_my_list WHERE profile_id=? AND (saved_at,movie_id)<(?,?) ORDER BY saved_at DESC,movie_id DESC LIMIT ?",
                    (rs,n)->new SavedRow(rs.getObject("movie_id",UUID.class),rs.getTimestamp("saved_at").toInstant()),profile,Timestamp.from(cursor.savedAt()),cursor.movieId(),limit+1);
        boolean more=rows.size()>limit;
        if(more) rows=rows.subList(0,limit);
        var published=movies.findPublished(rows.stream().map(SavedRow::movieId).toList()).stream()
                .collect(Collectors.toMap(com.movieplatform.catalog.PublishedMovie::id,value->value));
        var items=rows.stream().filter(row->published.containsKey(row.movieId())).map(row->{
            var movie=published.get(row.movieId());
            return new SavedMovie(row.movieId(),movie.title(),movie.releaseYear(),row.savedAt());
        }).toList();
        return new MyListPage(items,more?encode(rows.getLast()):null);
    }
    void save(UUID account,UUID profile,UUID movie) {
        profiles.lockOwned(account,profile);
        if(movies.findPublished(List.of(movie)).isEmpty()) throw new MyListProblem(404);
        if(Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM activity_my_list WHERE profile_id=? AND movie_id=?)",Boolean.class,profile,movie))) return;
        if(jdbc.queryForObject("SELECT count(*) FROM activity_my_list WHERE profile_id=?",Integer.class,profile)>=500) throw new MyListProblem(409);
        jdbc.update("INSERT INTO activity_my_list(profile_id,movie_id) VALUES (?,?) ON CONFLICT DO NOTHING",profile,movie);
    }
    void remove(UUID account,UUID profile,UUID movie) {
        profiles.lockOwned(account,profile);
        jdbc.update("DELETE FROM activity_my_list WHERE profile_id=? AND movie_id=?",profile,movie);
    }
    @EventListener
    @Transactional(propagation=Propagation.MANDATORY)
    public void profileDeleted(ProfileDeleted event) {
        jdbc.update("DELETE FROM activity_my_list WHERE profile_id=?",event.profileId());
    }
    private static String encode(SavedRow row) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString((row.savedAt()+"|"+row.movieId()).getBytes(StandardCharsets.UTF_8));
    }
    private static SavedRow decode(String value) {
        if(value==null) return null;
        if(value.isBlank() || value.length()>160) throw new MyListProblem(400);
        try {
            String[] parts=new String(Base64.getUrlDecoder().decode(value),StandardCharsets.UTF_8).split("\\|",-1);
            if(parts.length!=2) throw new IllegalArgumentException();
            Instant instant=Instant.parse(parts[0]);
            // Reject timestamps outside PostgreSQL/JDBC's supported practical range before SQL binding.
            if(instant.isBefore(Instant.parse("0001-01-01T00:00:00Z")) || instant.isAfter(Instant.parse("9999-12-31T23:59:59Z"))) throw new IllegalArgumentException();
            return new SavedRow(UUID.fromString(parts[1]),instant);
        } catch(RuntimeException invalid) { throw new MyListProblem(400); }
    }
}
record SavedRow(UUID movieId,Instant savedAt) { }
record SavedMovie(UUID movieId,String title,Integer releaseYear,Instant savedAt) { }
record MyListPage(List<SavedMovie> items,String nextCursor) { }
class MyListProblem extends RuntimeException {
    final int status;
    MyListProblem(int status) { this.status=status; }
}
