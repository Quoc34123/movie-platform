package com.movieplatform.catalog.internal;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.LocalDate;
import java.util.*;

/** Reads a bounded TV hierarchy; never writes catalog data or downloads media. */
@Component
class CatalogTmdbSeriesClient {
    private static final int ROOT_BYTES = 512 * 1024, SEASON_BYTES = 4 * 1024 * 1024;
    private final CatalogTmdbClient http;
    CatalogTmdbSeriesClient(CatalogTmdbClient http) { this.http=http; }
    void validate(int id) { if(id<=0) throw new IllegalArgumentException("Invalid source ID"); http.validate(id); }

    TmdbSearchResult search(String query, int page) throws Exception {
        validate(1);
        if(query==null || query.strip().length()<2 || query.codePointCount(0,query.length())>120
                || query.codePoints().anyMatch(Character::isISOControl) || !unicode(query) || page<1 || page>500)
            throw new IllegalArgumentException("Invalid search");
        JsonNode root=http.request("/search/tv?query="+java.net.URLEncoder.encode(query.strip(),StandardCharsets.UTF_8)
                +"&page="+page+"&language=vi-VN&include_adult=false",ROOT_BYTES);
        int actual=integer(root,"page",1,500), total=integer(root,"total_pages",0,Integer.MAX_VALUE);
        if(actual!=page) throw invalid();
        JsonNode rows=root.get("results");
        if(rows==null || !rows.isArray() || rows.size()>20) throw invalid();
        List<TmdbDetails> items=new ArrayList<>();
        for(JsonNode row:rows) items.add(metadata(row,integer(row,"id",1,Integer.MAX_VALUE),"name","first_air_date",null));
        return new TmdbSearchResult(List.copyOf(items),actual,total);
    }

    TmdbSeriesPreview preview(int id) throws Exception {
        validate(id);
        JsonNode root=http.request("/tv/"+id+"?language=vi-VN",ROOT_BYTES);
        TmdbDetails series=metadata(root,id,"name","first_air_date",null);
        JsonNode values=root.get("seasons");
        if(values==null || !values.isArray() || values.size()>1000) throw invalid();
        List<TmdbSeasonSummary> seasons=new ArrayList<>(); Set<Integer> numbers=new HashSet<>();
        boolean specials=false, supported=true;
        for(JsonNode season:values) {
            int number=integer(season,"season_number",0,9999);
            if(!numbers.add(number)) throw invalid();
            if(number==0) { specials=true; continue; }
            if(number>999) supported=false;
            seasons.add(new TmdbSeasonSummary(integer(season,"id",1,Integer.MAX_VALUE),number,
                    text(season,"name",200,false,"Season "+number),integer(season,"episode_count",0,100000)));
        }
        seasons.sort(Comparator.comparingInt(TmdbSeasonSummary::number));
        supported &= !seasons.isEmpty() && seasons.size()<=50
                && seasons.stream().mapToLong(TmdbSeasonSummary::episodeCount).sum()<=1000;
        return new TmdbSeriesPreview(series,List.copyOf(seasons),specials,supported,null);
    }

    TmdbSeriesBundle load(int id) throws Exception {
        TmdbSeriesPreview preview=preview(id);
        if(!preview.importable()) throw new IllegalArgumentException("Series exceeds supported hierarchy limits");
        List<TmdbImportedSeason> seasons=new ArrayList<>(); Set<Integer> remoteEpisodes=new HashSet<>(); int count=0;
        for(TmdbSeasonSummary season:preview.seasons()) {
            JsonNode root=http.request("/tv/"+id+"/season/"+season.number()+"?language=vi-VN",SEASON_BYTES);
            if(integer(root,"id",1,Integer.MAX_VALUE)!=season.tmdbId()
                    || integer(root,"season_number",1,999)!=season.number()) throw invalid();
            JsonNode rows=root.get("episodes");
            if(rows==null || !rows.isArray() || rows.size()!=season.episodeCount() || rows.size()>1000-count) throw invalid();
            List<TmdbImportedEpisode> episodes=new ArrayList<>(); Set<Integer> numbers=new HashSet<>();
            for(JsonNode row:rows) {
                int number=integer(row,"episode_number",1,999), remote=integer(row,"id",1,Integer.MAX_VALUE);
                if(!numbers.add(number) || !remoteEpisodes.add(remote)
                        || integer(row,"season_number",1,999)!=season.number()) throw invalid();
                if(row.hasNonNull("show_id") && integer(row,"show_id",1,Integer.MAX_VALUE)!=id) throw invalid();
                TmdbDetails metadata=metadata(row,remote,"name","air_date","Episode "+number);
                String still=CatalogTmdbClient.image(row.get("still_path"),"w500");
                metadata=new TmdbDetails(metadata.title(),metadata.synopsis(),metadata.releaseYear(),null,metadata.releaseDate(),
                        metadata.runtimeMinutes(),List.of(),still,null,metadata.voteAverage());
                episodes.add(new TmdbImportedEpisode(remote,number,metadata));
            }
            episodes.sort(Comparator.comparingInt(TmdbImportedEpisode::number)); count+=episodes.size();
            seasons.add(new TmdbImportedSeason(season.number(),text(root,"name",200,false,season.title()),List.copyOf(episodes)));
        }
        return new TmdbSeriesBundle(preview.series(),List.copyOf(seasons));
    }

    private TmdbDetails metadata(JsonNode node,int expected,String titleKey,String dateKey,String fallback) throws CatalogTmdbFailure {
        if(integer(node,"id",1,Integer.MAX_VALUE)!=expected) throw invalid();
        String title=text(node,titleKey,200,false,fallback), synopsis=text(node,"overview",4000,true,"");
        String date=text(node,dateKey,10,false,""); LocalDate released=null;
        try { if(!date.isEmpty()) released=LocalDate.parse(date); } catch(java.time.format.DateTimeParseException failure) { throw invalid(); }
        if(released!=null && (released.getYear()<1888 || released.getYear()>2100)) throw invalid();
        Integer runtime=null;
        if(node.hasNonNull("runtime")) { int value=integer(node,"runtime",0,Integer.MAX_VALUE); if(value>0) runtime=value; }
        Double rating=null;
        if(node.hasNonNull("vote_average")) {
            JsonNode value=node.get("vote_average");
            if(!value.isNumber() || !Double.isFinite(value.doubleValue()) || value.doubleValue()<0 || value.doubleValue()>10) throw invalid();
            rating=value.doubleValue();
        }
        List<TmdbGenre> genres=new ArrayList<>(); Set<Integer> ids=new HashSet<>();
        if(node.hasNonNull("genres")) {
            JsonNode rows=node.get("genres"); if(!rows.isArray() || rows.size()>20) throw invalid();
            for(JsonNode genre:rows) { int id=integer(genre,"id",1,Integer.MAX_VALUE); if(ids.add(id)) genres.add(new TmdbGenre(id,text(genre,"name",60,false,null))); }
        }
        return new TmdbDetails(title,synopsis,released==null?null:released.getYear(),expected,released,runtime,List.copyOf(genres),
                CatalogTmdbClient.image(node.get("poster_path"),"w500"),CatalogTmdbClient.image(node.get("backdrop_path"),"w1280"),rating);
    }
    private static int integer(JsonNode node,String key,int minimum,int maximum) throws CatalogTmdbFailure {
        JsonNode value=node.get(key);
        if(value==null || !value.isIntegralNumber() || !value.canConvertToInt() || value.intValue()<minimum || value.intValue()>maximum) throw invalid();
        return value.intValue();
    }
    private static String text(JsonNode node,String key,int maximum,boolean multiline,String fallback) throws CatalogTmdbFailure {
        JsonNode value=node.get(key);
        if(value==null || value.isNull()) { if(fallback!=null) return fallback; throw invalid(); }
        if(!value.isTextual()) throw invalid(); String result=value.asText().strip();
        if(result.isEmpty() && fallback!=null) return fallback;
        if(result.isEmpty() || result.codePointCount(0,result.length())>maximum || !unicode(result)
                || result.codePoints().anyMatch(c->Character.isISOControl(c) && !(multiline && (c=='\n' || c=='\r' || c=='\t')))) throw invalid();
        return result;
    }
    private static boolean unicode(String value) {
        for(int i=0;i<value.length();i++) {
            char c=value.charAt(i); if(Character.isLowSurrogate(c)) return false;
            if(Character.isHighSurrogate(c) && (++i==value.length() || !Character.isLowSurrogate(value.charAt(i)))) return false;
        }
        return true;
    }
    private static CatalogTmdbFailure invalid() { return new CatalogTmdbFailure(false,Duration.ZERO); }
}
