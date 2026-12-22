# TMDB metadata verification

Run against the application, not TMDB directly. The provider token belongs only in the backend environment.

```powershell
postman collection lint postman/collections/tmdb-metadata -f warning
postman collection run postman/collections/tmdb-metadata -e postman/environments/local.environment.yaml --no-report-events
```

Without `access_token`, only anonymous protection and CSRF reads execute; authenticated checks are skipped, not counted as verified. For the full suite use a local, uncommitted environment with an Admin `access_token` and `allow_tmdb_import` set to string `true`. The runner cookie jar retains the CSRF cookie. Fresh import mutates Catalog only; repeats must return 409. Never set the TMDB provider token as the caller token.

The authored simulation can be started with `postman simulation run postman/simulations/tmdb-metadata/tmdb-metadata.sim.yaml --port 4520 --no-history`. Configure the backend `TMDB_BASE_URL=http://localhost:4520/tmdb/3` and `TMDB_ACCESS_TOKEN=fixture-token` on a test instance. From Docker use `host.docker.internal` instead of localhost. Do not replace a configured live server token for a production deployment. The mock is a small documented contract subset; it does not establish live provider success.
