package com.movieplatform.catalog.internal;

import com.movieplatform.catalog.PublishedEpisode;
import com.movieplatform.catalog.SeriesEpisodes;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;

@Service
class CatalogSeriesStore implements SeriesEpisodes {
    private final JdbcTemplate jdbc;
    private final CatalogStore movies;
    private final TransactionTemplate transactions;
    CatalogSeriesStore(JdbcTemplate jdbc, CatalogStore movies, PlatformTransactionManager manager) {
        this.jdbc=jdbc; this.movies=movies; this.transactions=new TransactionTemplate(manager);
    }
    private CatalogMovie series(UUID id, boolean published) {
        CatalogMovie parent=movies.movie(id,published);
        if (!parent.contentType().equals("SERIES")) throw new CatalogProblem(404);
        return parent;
    }
    SeriesHierarchy hierarchy(UUID id, boolean published) {
        return transactions.execute(status -> {
            series(id,published);
            var episodes=episodeRows(id,published);
            var seasons=jdbc.query("SELECT id,series_id,number,title FROM catalog_seasons WHERE series_id=? ORDER BY number LIMIT 50",(rs,n)->
                new CatalogSeason(rs.getObject("id",UUID.class),id,rs.getInt("number"),rs.getString("title"),
                    episodes.stream().filter(e->e.seasonId().equals(rsUuid(rs,"id"))).toList()),id);
            return new SeriesHierarchy(id,seasons);
        });
    }
    @Override public List<PublishedEpisode> episodes(UUID id) {
        try {
            return transactions.execute(status -> {
                CatalogMovie parent=series(id,true);
                return episodeRows(id,true).stream().map(e->new PublishedEpisode(e.id(),id,parent.title(),e.seasonNumber(),e.number(),e.title())).toList();
            });
        } catch(CatalogProblem missing) {
            if(missing.status()==404) throw new com.movieplatform.catalog.CatalogContentNotFound();
            throw missing;
        }
    }
    EpisodeContext context(UUID id) {
        return context(id,true);
    }
    EpisodeContext context(UUID id, boolean published) {
        return transactions.execute(status -> {
            UUID parent=episodeParent(id);
            CatalogMovie series=series(parent,published);
            var episodes=episodeRows(parent,published);
            for(int i=0;i<episodes.size();i++) if(episodes.get(i).id().equals(id))
                return new EpisodeContext(episodes.get(i),new EpisodeSeries(parent,series.title(),series.poster(),series.backdrop()),
                    i==0?null:episodes.get(i-1),i+1==episodes.size()?null:episodes.get(i+1));
            throw new CatalogProblem(404);
        });
    }
    CatalogSeason createSeason(UUID id, SeasonInput input) {
        validateSeason(input);
        return mutate(() -> {
            lockSeries(id);
            if(jdbc.queryForObject("SELECT count(*) FROM catalog_seasons WHERE series_id=?",Integer.class,id)>=50) throw new CatalogProblem(409);
            UUID season=UUID.randomUUID();
            jdbc.update("INSERT INTO catalog_seasons(id,series_id,number,title) VALUES(?,?,?,?)",season,id,input.number(),input.title().trim());
            return new CatalogSeason(season,id,input.number(),input.title().trim(),List.of());
        });
    }
    CatalogSeason replaceSeason(UUID id, SeasonInput input) {
        validateSeason(input);
        return mutate(() -> {
            UUID parent=seasonParent(id); lockSeries(parent);
            if(jdbc.update("UPDATE catalog_seasons SET number=?,title=? WHERE id=?",input.number(),input.title().trim(),id)==0) throw new CatalogProblem(404);
            return new CatalogSeason(id,parent,input.number(),input.title().trim(),episodeRows(parent,false).stream().filter(e->e.seasonId().equals(id)).toList());
        });
    }
    void deleteSeason(UUID id) {
        mutate(() -> { lockSeries(seasonParent(id)); if(jdbc.update("DELETE FROM catalog_seasons WHERE id=?",id)==0) throw new CatalogProblem(404); return null; });
    }
    CatalogEpisode createEpisode(UUID season, EpisodeInput input) {
        validateEpisode(input);
        return mutate(() -> {
            UUID parent=seasonParent(season); lockSeries(parent);
            if(jdbc.queryForObject("SELECT count(*) FROM catalog_episodes WHERE series_id=?",Integer.class,parent)>=1000) throw new CatalogProblem(409);
            UUID id=UUID.randomUUID();
            jdbc.update("INSERT INTO catalog_movies(id,title,synopsis,release_year,published,poster_url,content_type) VALUES(?,?,?,?,?,?,'EPISODE')",
                id,input.title().trim(),input.synopsis().trim(),input.releaseYear(),Boolean.TRUE.equals(input.published()),input.poster());
            jdbc.update("INSERT INTO catalog_episodes(id,series_id,season_id,number) VALUES(?,?,?,?)",id,parent,season,input.number());
            return episodeRows(parent,false).stream().filter(e->e.id().equals(id)).findFirst().orElseThrow();
        });
    }
    CatalogEpisode replaceEpisode(UUID id, EpisodeInput input) {
        validateEpisode(input);
        return mutate(() -> {
            UUID parent=episodeParent(id); lockSeries(parent);
            if(jdbc.update("UPDATE catalog_episodes SET number=? WHERE id=?",input.number(),id)==0) throw new CatalogProblem(404);
            jdbc.update("UPDATE catalog_movies SET title=?,synopsis=?,release_year=?,published=?,poster_url=?,updated_at=CURRENT_TIMESTAMP,sync_generation=sync_generation+1 WHERE id=?",
                input.title().trim(),input.synopsis().trim(),input.releaseYear(),Boolean.TRUE.equals(input.published()),input.poster(),id);
            return episodeRows(parent,false).stream().filter(e->e.id().equals(id)).findFirst().orElseThrow();
        });
    }
    void deleteEpisode(UUID id) {
        mutate(() -> { lockSeries(episodeParent(id)); movies.deleteMovie(id); return null; });
    }
    private UUID seasonParent(UUID id) { return parent("SELECT series_id FROM catalog_seasons WHERE id=?",id); }
    private UUID episodeParent(UUID id) { return parent("SELECT series_id FROM catalog_episodes WHERE id=?",id); }
    private UUID parent(String sql,UUID id) {
        var rows=jdbc.query(sql,(rs,n)->rs.getObject(1,UUID.class),id);
        if(rows.isEmpty()) throw new CatalogProblem(404); return rows.getFirst();
    }
    private void lockSeries(UUID id) {
        // Statement triggers lock revision first; all explicit domain locks follow it.
        jdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1 FOR UPDATE",Long.class);
        var rows=jdbc.query("SELECT content_type FROM catalog_movies WHERE id=? FOR UPDATE",(rs,n)->rs.getString(1),id);
        if(rows.isEmpty() || !rows.getFirst().equals("SERIES")) throw new CatalogProblem(404);
    }
    private <T> T mutate(Supplier<T> action) {
        try { return transactions.execute(status->action.get()); }
        catch(DataIntegrityViolationException conflict) { throw new CatalogProblem(409); }
    }
    private List<CatalogEpisode> episodeRows(UUID parent,boolean published) {
        return jdbc.query("""
            SELECT m.id,e.series_id,e.season_id,s.number AS season_number,e.number,m.title,m.synopsis,m.release_year,m.published,
                %s AS poster
            FROM catalog_episodes e JOIN catalog_seasons s ON s.id=e.season_id
            JOIN catalog_movies m ON m.id=e.id JOIN catalog_movies p ON p.id=e.series_id
            WHERE e.series_id=?
            """.formatted(published?"coalesce(m.poster_url,p.poster_url)":"m.poster_url")+(published?" AND m.published AND p.published":"")+" ORDER BY s.number,e.number LIMIT 1000",(rs,n)->
                new CatalogEpisode(rs.getObject("id",UUID.class),parent,rs.getObject("season_id",UUID.class),rs.getInt("season_number"),rs.getInt("number"),
                    rs.getString("title"),rs.getString("synopsis"),rs.getObject("release_year",Integer.class),rs.getBoolean("published"),rs.getString("poster")),parent);
    }
    private static UUID rsUuid(ResultSet rs,String column) { try {return rs.getObject(column,UUID.class);} catch(SQLException e){throw new IllegalStateException(e);} }
    private static void validateSeason(SeasonInput input) {
        if(input==null || !validNumber(input.number()) || !validText(input.title(),200,false)) throw new CatalogProblem(400);
    }
    private static void validateEpisode(EpisodeInput input) {
        if(input==null || !validNumber(input.number()) || !validText(input.title(),200,false) || !validText(input.synopsis(),4000,true)
            || input.releaseYear()!=null && (input.releaseYear()<1888 || input.releaseYear()>2100)) throw new CatalogProblem(400);
        if(input.poster()!=null) {
            try {
                URI uri=URI.create(input.poster());
                boolean root=input.poster().startsWith("/") && !input.poster().startsWith("//") && !input.poster().contains("\\");
                boolean https="https".equalsIgnoreCase(uri.getScheme()) && uri.getHost()!=null && uri.getUserInfo()==null;
                if(input.poster().length()>2048 || input.poster().codePoints().anyMatch(Character::isISOControl) || (!root && !https)) throw new CatalogProblem(400);
            } catch(IllegalArgumentException bad) { throw new CatalogProblem(400); }
        }
    }
    private static boolean validNumber(Integer n) {return n!=null && n>=1 && n<=999;}
    private static boolean validText(String text,int max,boolean empty) {
        if(text==null || !empty && text.trim().isEmpty() || text.codePointCount(0,text.length())>max
            || text.codePoints().anyMatch(cp->cp==0 || !empty && Character.isISOControl(cp))) return false;
        for(int i=0;i<text.length();i++) {
            char c=text.charAt(i);
            if(Character.isLowSurrogate(c)) return false;
            if(Character.isHighSurrogate(c) && (i+1==text.length() || !Character.isLowSurrogate(text.charAt(++i)))) return false;
        }
        return true;
    }
}
