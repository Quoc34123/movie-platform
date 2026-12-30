package com.movieplatform.catalog;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Published-only ranking attribution and bounded card reads across module boundaries. */
public interface RankingCatalog {
    Optional<UUID> rankingTitle(UUID movieId);
    List<RankingMovie> cards(List<UUID> titleIds);
}
