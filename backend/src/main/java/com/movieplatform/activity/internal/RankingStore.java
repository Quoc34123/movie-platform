package com.movieplatform.activity.internal;

import com.movieplatform.catalog.RankingCatalog;
import com.movieplatform.catalog.RankingMovie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.time.LocalDate;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
class RankingStore {
    private final JdbcTemplate jdbc;
    private final RankingCatalog catalog;
    RankingStore(JdbcTemplate jdbc,RankingCatalog catalog) { this.jdbc=jdbc; this.catalog=catalog; }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public HomeRankings read() {
        LocalDate today=jdbc.queryForObject("SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date",LocalDate.class);
        return new HomeRankings(ranked(true,10,today),ranked(false,12,today));
    }

    private List<RankingMovie> ranked(boolean trending,int limit,LocalDate today) {
        var result=new ArrayList<RankingMovie>();
        for(int offset=0;result.size()<limit;offset+=50) {
            String window=trending?" AND view_day>=?":"";
            Object[] parameters=trending?new Object[]{today,today.minusDays(6),offset}:new Object[]{today,offset};
            var ids=jdbc.query("""
                SELECT title_id FROM activity_qualified_views
                WHERE view_day<=? %s
                GROUP BY title_id ORDER BY count(*) DESC,title_id ASC LIMIT 50 OFFSET ?
                """.formatted(window),(rs,n)->rs.getObject("title_id",UUID.class),parameters);
            if(ids.isEmpty()) break;
            var cards=catalog.cards(ids).stream().collect(Collectors.toMap(RankingMovie::id,Function.identity()));
            for(UUID id:ids) {
                var card=cards.get(id);
                if(card!=null && (trending || card.contentType().equals("MOVIE"))) result.add(card);
                if(result.size()==limit) break;
            }
            if(ids.size()<50) break;
        }
        return List.copyOf(result);
    }
}
record HomeRankings(List<RankingMovie> trending,List<RankingMovie> popular) { }
