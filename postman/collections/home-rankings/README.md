# Home rankings

Anonymous, read-only checks against the real deployed API. Does not seed views, modify accounts, send email or call TMDB. Empty rankings are valid until users qualify by watching FULL media.

```powershell
postman collection lint postman/collections/home-rankings -f warning
postman collection run postman/collections/home-rankings -e postman/environments/local.environment.yaml --no-report-events
```

`RankingApiTests` and `ViewObservationTests` exercise seeded ranking order, publication filtering, UTC boundaries, qualification and daily deduplication in disposable PostgreSQL. `PlaybackApiTests.qualifiedViewsRequireAcceptedFullProgressAndCannotBeInflatedByRestartsOrOldWriters` exercises real authenticated checkpoint writes, writer fencing and history clearing. The saved HTTP checks cover the public read shape/caps and absence of viewer identifiers; they do not prove every playback path or the existence of organic traffic.
