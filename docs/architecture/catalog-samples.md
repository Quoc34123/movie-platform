# Local catalog samples

Run from the repository root with the local Compose database running:

```powershell
./scripts/Seed-Catalog.ps1
```

The script adds 24 original fictional movie records, nine genre names and four
published collections. Each movie synopsis starts with `DEMO CATALOG` so the
sample data is recognizable in the normal application, including search and
detail pages. There are two upcoming releases. This is persistent database
data, separate from the frontend's `?preview=cinema` visual fixtures.

Open `/movies`, `/browse`, `/genres`, `/search?q=signal` or the homepage.
The catalog supports cursor pagination; use Load more to see all 24 films.

The seed runs in one transaction with an advisory lock, stable UUIDs and
insert-only conflict handling. Rerunning it does not overwrite movie edits or
remove existing records, accounts, subscriptions or media. Existing genre names
are reused. Catalog revision triggers invalidate public API caches normally.
It is an explicit local development command, not a startup migration or a
production provisioning step.

These are metadata samples without attached posters, trailers or full films.
Artwork uses the existing UI fallback. Playback correctly reports unavailable
media until a real asset is uploaded and processed through the supported media
workflow. No playback URLs, entitlements, popularity rankings, ratings or TV
episodes are fabricated.
