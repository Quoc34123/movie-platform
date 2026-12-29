package com.movieplatform.catalog.internal;

import com.movieplatform.jobs.JobQueue;
import com.movieplatform.jobs.JobRequest;
import com.movieplatform.jobs.JobStatusReader;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.UUID;

@Service
class CatalogTmdbSeriesImports {
    private final JdbcTemplate jdbc;
    private final CatalogTmdbImport metadata;
    private final JobQueue jobs;
    private final JobStatusReader states;
    private final TransactionTemplate transactions;
    CatalogTmdbSeriesImports(JdbcTemplate jdbc,CatalogTmdbImport metadata,JobQueue jobs,JobStatusReader states,PlatformTransactionManager manager) {
        this.jdbc=jdbc; this.metadata=metadata; this.jobs=jobs; this.states=states; this.transactions=new TransactionTemplate(manager);
    }
    UUID existing(int id) { return metadata.existing(id,"SERIES"); }

    TmdbSeriesImportStatus enqueue(int tmdbId) {
        if(tmdbId<=0) throw new CatalogProblem(400);
        return transactions.execute(tx->{
            // Serialize a source identity across API replicas without holding catalog row locks.
            jdbc.execute("SELECT pg_advisory_xact_lock(129999,"+tmdbId+")");
            if(existing(tmdbId)!=null) throw new CatalogProblem(409);
            var previous=jdbc.query("SELECT job_id,finished FROM catalog_tmdb_series_imports WHERE tmdb_id=? FOR UPDATE",(rs,n)->
                    new Previous(rs.getObject(1,UUID.class),rs.getBoolean(2)),tmdbId);
            // A worker may have committed while this request waited for the import row.
            if(existing(tmdbId)!=null) throw new CatalogProblem(409);
            if(!previous.isEmpty() && !previous.getFirst().finished()) {
                UUID old=previous.getFirst().jobId(); String state=states.status(old);
                if("queued".equals(state) || "processing".equals(state)) return status(old);
            }
            UUID job=jobs.enqueue(new JobRequest("catalog.tmdb-series-import","{\"tmdbId\":"+tmdbId+"}","tmdb-series:"+tmdbId+":"+UUID.randomUUID()));
            jdbc.update("""
                INSERT INTO catalog_tmdb_series_imports(tmdb_id,job_id) VALUES (?,?)
                ON CONFLICT (tmdb_id) DO UPDATE SET job_id=EXCLUDED.job_id,series_id=NULL,finished=false,
                    season_count=0,episode_count=0,created_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
                """,tmdbId,job);
            return status(job);
        });
    }
    TmdbSeriesImportStatus status(UUID jobId) {
        var rows=jdbc.query("SELECT tmdb_id,series_id,finished,season_count,episode_count FROM catalog_tmdb_series_imports WHERE job_id=?",(rs,n)->
                new Result(rs.getInt(1),rs.getObject(2,UUID.class),rs.getBoolean(3),rs.getInt(4),rs.getInt(5)),jobId);
        if(rows.isEmpty()) throw new CatalogProblem(404);
        Result result=rows.getFirst(); String state=result.finished()?"succeeded":states.status(jobId);
        // Separate reads can observe an old import row followed by a newer queue result.
        // Only the catalog's committed marker can announce success and its result ID.
        if(!result.finished() && "succeeded".equals(state)) state="processing";
        if(state==null || !java.util.Set.of("queued","processing","succeeded","failed").contains(state)) state="failed";
        return new TmdbSeriesImportStatus(jobId,result.tmdbId(),state,result.seriesId(),result.seasons(),result.episodes());
    }
    boolean current(int tmdbId,UUID jobId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM catalog_tmdb_series_imports WHERE tmdb_id=? AND job_id=? AND NOT finished)",Boolean.class,tmdbId,jobId));
    }
    UUID complete(int tmdbId,UUID jobId,TmdbSeriesBundle bundle) {
        if(bundle.series().tmdbId()!=tmdbId || bundle.seasons().size()>50
                || bundle.seasons().stream().mapToLong(s->s.episodes().size()).sum()>1000) throw new IllegalArgumentException("Invalid import bundle");
        return transactions.execute(tx->{
            jdbc.queryForObject("SELECT revision FROM catalog_cache_state WHERE id=1 FOR UPDATE",Long.class);
            var rows=jdbc.query("SELECT job_id,finished FROM catalog_tmdb_series_imports WHERE tmdb_id=? FOR UPDATE",(rs,n)->
                    new Previous(rs.getObject(1,UUID.class),rs.getBoolean(2)),tmdbId);
            if(rows.isEmpty() || !rows.getFirst().jobId().equals(jobId) || rows.getFirst().finished()) return null;
            UUID seriesId=UUID.randomUUID(); metadata.insert(seriesId,bundle.series(),"SERIES"); int episodes=0;
            for(TmdbImportedSeason season:bundle.seasons()) {
                UUID seasonId=UUID.randomUUID();
                jdbc.update("INSERT INTO catalog_seasons(id,series_id,number,title) VALUES (?,?,?,?)",seasonId,seriesId,season.number(),season.title());
                for(TmdbImportedEpisode episode:season.episodes()) {
                    UUID episodeId=UUID.randomUUID(); metadata.insert(episodeId,episode.metadata(),"EPISODE");
                    jdbc.update("INSERT INTO catalog_episodes(id,series_id,season_id,number) VALUES (?,?,?,?)",episodeId,seriesId,seasonId,episode.number());
                    episodes++;
                }
            }
            jdbc.update("UPDATE catalog_tmdb_series_imports SET series_id=?,finished=true,season_count=?,episode_count=?,updated_at=CURRENT_TIMESTAMP WHERE tmdb_id=? AND job_id=?",
                    seriesId,bundle.seasons().size(),episodes,tmdbId,jobId);
            return seriesId;
        });
    }
    private record Previous(UUID jobId,boolean finished) { }
    private record Result(int tmdbId,UUID seriesId,boolean finished,int seasons,int episodes) { }
}
