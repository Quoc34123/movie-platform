# Cinematic homepage

The root route renders `HomePage`. Existing catalog services supply featured films (first five available, not a popularity claim), release-year ordering within the fetched catalog page, upcoming films, genres and curated collection links. Continue Watching and save actions use the selected owned profile through IdentityClient, retaining its CSRF/access-token behavior and server playback checks. Resource failures are independent; no fake rating or ranking is inferred from catalog order.

The current API has no artwork/runtime/age-rating/rating fields and no trending, popular, series or recommendation feeds. Unknown metadata is omitted. Those feeds have clear empty states and working discovery links. The presentation interfaces in homeModel.ts allow future adapters to supply those values without changing cards or rails. Artwork failure uses a reserved-ratio fallback. The generic live hero fallback is labeled as original platform artwork rather than movie artwork.

## Development preview

Visit `http://localhost:5173/?preview=cinema` for every designed section populated with fictional fixtures. The banner, hero and rating source identify demo content. Playback/detail/trailer actions open an explanatory preview dialog; watchlist saves are only in memory. No fixture ID is written to a backend endpoint. HomeDemo.tsx and its artwork are dynamically imported behind import.meta.env.DEV and the explicit preview query. Production builds eliminate the demo import. The normal root route always uses services; API failures never silently switch to fixtures.

Original generated scene assets are stored locally as home-observatory.jpg, home-rain.jpg and home-horizon.jpg (about 203/285/118 KB). The scenes illustrate fictional film moods and genres; they are not posters for real movies. Local JPEG encoding preserves artwork while reducing the previous 2 MB hero payload. Cards reserve image ratios, lazy-load noncritical images and fade images in; the active hero image loads with high priority.

Hero rotation is manual by default. Opt-in autoplay pauses on hover/focus, hidden documents and reduced motion; indicators and previous/next controls remain available. Rails support native touch/keyboard scrolling and explicit scroll buttons. Hover actions also reveal on focus, and stay visible on touch devices. Upcoming cards navigate to detail instead of implying full playback before release.

## Checks

```powershell
npm.cmd --prefix frontend test -- src/features/home src/App.test.tsx --maxWorkers=1
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
cd frontend
node tests/homepage.mjs
```

The browser runner uses installed Playwright and Edge; it exercises the development preview and a separately mocked live API contract. It verifies ten sections, hero slide controls, safe preview actions, rail scrolling, 1024/768/390px widths, reduced motion, profile-scoped progress and watchlist writes. It does not claim real media playback or provider behavior. Screenshots are in `.artifacts/homepage`.
