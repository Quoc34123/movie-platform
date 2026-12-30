package com.movieplatform.catalog.internal;

import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import tools.jackson.databind.json.JsonMapper;
import java.util.List;
import java.util.UUID;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class CatalogSeriesCacheTests {
    final UUID series=UUID.randomUUID(),season=UUID.randomUUID();
    final CatalogEpisode episode=new CatalogEpisode(UUID.randomUUID(),series,season,1,1,"Episode","Story",2026,true,null);
    final JsonMapper json=JsonMapper.builder().build();

    @Test void publishedHierarchyUsesCachedValueWithoutAcquiringAnotherFill() {
        var hierarchy=new SeriesHierarchy(series,List.of(new CatalogSeason(season,series,1,"Season",List.of(episode))));
        var cache=cache(hierarchy);
        assertThat(cache.read("seasons:"+series,SeriesHierarchy.class,()->{ throw new AssertionError("Cached hierarchy must not reload"); })).isEqualTo(hierarchy);
    }
    @Test void publishedEpisodeContextUsesCachedValueWithoutReloading() {
        var context=new EpisodeContext(episode,new EpisodeSeries(series,"Series",null,null),null,null);
        var cache=cache(context);
        assertThat(cache.read("episode-context:"+episode.id(),EpisodeContext.class,()->{ throw new AssertionError("Cached episode context must not reload"); })).isEqualTo(context);
    }
    @Test void cachedHierarchyCannotExposeDraftEpisodes() {
        var draft=new CatalogEpisode(episode.id(),series,season,1,1,"Draft","Story",2026,false,null);
        var hierarchy=new SeriesHierarchy(series,List.of(new CatalogSeason(season,series,1,"Season",List.of(draft))));
        var cache=cache(hierarchy);
        assertThatThrownBy(()->cache.read("seasons:"+series,SeriesHierarchy.class,()->{ throw new AssertionError("Another owner holds the fill"); }))
            .isInstanceOf(CatalogProblem.class).satisfies(error->assertThat(((CatalogProblem)error).status()).isEqualTo(503));
    }
    @Test void cachedContextCannotExposeDraftNeighbors() {
        var draft=new CatalogEpisode(UUID.randomUUID(),series,season,1,2,"Draft","Story",2026,false,null);
        var context=new EpisodeContext(episode,new EpisodeSeries(series,"Series",null,null),null,draft);
        var cache=cache(context);
        assertThatThrownBy(()->cache.read("episode-context:"+episode.id(),EpisodeContext.class,()->{ throw new AssertionError("Another owner holds the fill"); }))
            .isInstanceOf(CatalogProblem.class).satisfies(error->assertThat(((CatalogProblem)error).status()).isEqualTo(503));
    }
    @SuppressWarnings("unchecked")
    private CatalogPublicCache cache(Object value) {
        var redis=mock(StringRedisTemplate.class);
        ValueOperations<String,String> values=mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(values);
        when(values.get(anyString())).thenReturn(json.writeValueAsString(value));
        var coordination=mock(CatalogCacheCoordination.class);
        when(coordination.revision(anyLong())).thenReturn(1L);
        return new CatalogPublicCache(redis,json,coordination);
    }
}
