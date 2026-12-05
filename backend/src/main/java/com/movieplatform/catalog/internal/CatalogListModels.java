package com.movieplatform.catalog.internal;

import java.util.List;
import java.util.UUID;

record CatalogListInput(String slug, String name, String description, Boolean published, List<UUID> movieIds) { }
record CatalogListSummary(UUID id, String slug, String name, String description) { }
record CatalogListAdmin(UUID id, String slug, String name, String description, boolean published, List<UUID> movieIds) { }
record CatalogListPublic(UUID id, String slug, String name, String description, List<CatalogMovie> movies) { }
record CatalogListPage<T>(List<T> items, UUID nextCursor) { }
