# Dota 2 Leaderboards

[dota2leaderboards.com](https://dota2leaderboards.com/) is a responsive viewer for the official Dota 2 division leaderboards for Europe, the Americas, China, and Southeast Asia.

## Features

- Filter by region, country, player name, or team tag.
- Choose how many players appear on each page and move through the complete regional leaderboard.
- Use the browser's Ctrl+F search across the entire selected region, including players outside the current page.
- Pin players, filter to pinned players, and save named views in local browser storage.
- Compare rank changes over 8 hours, 24 hours, 7 days, or 30 days.
- Copy permanent links that include the selected region, country, row count, rank-change window, and shared pins. Existing compact and verbose query links remain supported.
- Open crawlable region and country URLs with page-specific titles, descriptions, canonical links, and structured leaderboard data.

## Local development

Use Node.js 24, which matches the deployment workflow.

```bash
npm ci
npm start
```

Run the frontend tests and optimized production build with:

```bash
npm run test:ci
npm run build
```

The production output is written to `build/`. The post-build step creates static HTML entry points for each current region and country leaderboard and writes their canonical URLs to the deployed sitemap.

## Search indexing

Legacy regional `/all` URLs, including `/europe/all/`, serve the same region page and canonical URL as `/europe/`. They retain query settings, preload the correct regional data, and stay out of the sitemap.

Region and country pages include crawlable pagination at `/europe/page/2/` and `/europe/finland/page/2/`. Each generated page contains 25 players, its own canonical URL, and real links to adjacent pages. The interactive controls retain their layout, keyboard behavior, swipe navigation, row-count settings, and whole-region Ctrl+F. Existing first-page, query, compact, pinned-player, and saved-view links remain supported. Alternate row counts canonicalize to the page covering the same starting rank range.

Country pages are generated from the current ranked players in each region at every build. A country that gains players automatically gets its page and sitemap entry again; absence from one snapshot does not permanently exclude it. A small availability map embedded in each generated document makes region-tab links valid before any data request. Region tabs preserve the country when available and otherwise open the destination region without a country filter. Successful prefetches keep availability current; a failed request does not establish country absence.

The interactive page retains a contextual accessible heading without adding visible elements. Titles, descriptions, canonicals, and structured data follow the displayed leaderboard and pagination after navigation.

The build checks that every sitemap URL has a generated HTML page with its own canonical URL, that leaderboard pages allow indexing, and that static leaderboard links point to generated pages. Missing static pages use GitHub Pages' HTTP 404 response and redirect visitors to the main page with JavaScript and a meta-refresh fallback. A failed data request keeps the requested country URL available for retry, because a failed request does not establish whether the country exists.

The November 26, 2026 Search Console export ends on November 16. Indexed URLs fell from a peak of 363 to 312 (14%); it lists 108 not found, 11 redirects, 28 crawled but not indexed, and 51 discovered but not indexed. Average daily impressions in the final 14 days fell 19.4% against the preceding 14 days. The export has no affected URLs, search clicks, queries, or positions, so it cannot identify the broken URLs or establish the cause of the traffic decline. On November 27, all 363 live sitemap URLs returned HTTP 200 without redirects. Export the URL examples from an issue's details to investigate the remaining exclusions. Expected trailing-slash redirects and currently unavailable country pages do not need to be indexed. See [Google's Page indexing report guidance](https://support.google.com/webmasters/answer/7440203?hl=en).

## Loading and analytics follow-up

Each generated page preloads only its own region's leaderboard. Other regions are fetched when their tabs are hovered, focused, or opened, and reused from the cache. A loading indicator in the selected tab marks pending region switches while the previous rows remain visible. Rank history loads only when enabled.

Analytics behavior is unchanged in this release. The GA4 web stream currently enables automatic browser-history page views. Before adopting manual page-view tracking, disable **Page changes based on browser history events** in the stream's Enhanced measurement settings. `send_page_view: false` disables the initial automatic view but does not disable automatic history views. See [Google's manual page-view guidance](https://developers.google.com/analytics/devguides/collection/ga4/views#disable_page_changes_based_on_browser_history_events).

The supplied analytics snapshot covers July 4 through October 1, 2026, with 2,054 active users and 50.6 seconds of average engagement. It has no device breakdown, feature-event breakdown, or Search Console query/click/position data. The accompanying Coverage ZIP contains the earlier indexing export, so it does not establish search click-through rates or query-specific opportunities.

## Leaderboard data

Current repository snapshots are stored in `public/data/<region>/v0001.json`. Rank history is stored separately in `public/data/<region>/history.v0001.json` so refreshing a leaderboard cannot discard previously collected history. The production build omits only `player_identities` from the browser-facing copy of `v0001.json`; it preserves every leaderboard row, player key, alias, and timestamp. Ctrl+F continues to search the complete regional player list. The full updater registry stays in the repository snapshot: use repository data for identity backups and restores, not the reduced browser download.

Player keys are assigned by the updater and persisted in each snapshot's `player_identities` registry. The first refresh seeds this registry from the previously published snapshot, preserving existing keys and history. An unambiguous normalized name and country keep the same key when the player joins, leaves, or changes teams. The registry remembers absent players and previously observed teams across refreshes and restarts, independently of the eight-hour history interval. Cosmetic name formatting and team-tag changes also retain identity.

Each row publishes `player_key` and any safe `player_key_aliases`. The browser uses these for local pins, saved views, shared links (including older compact links), and historical rank comparisons. Snapshots without these fields still use the original key calculation. Existing historical ranks and local saved data are preserved. Identity metadata is stored with the snapshot so an atomic replacement publishes both together; invalid persisted identity or history data keeps that region's existing files.

The original player-key calculation and URL formats remain compatibility contracts. Tests check legacy browser keys before migration and published keys and aliases afterward, through unambiguous team changes and restart. Transfer checks consider every remembered identity, including absent players with the same name and country; uniqueness in the current leaderboard alone is insufficient. Tests also load existing query, path, and compact links in all regions without changing their URLs or settings, and cover version-1 settings combinations with 50 cross-region pins.

An empty source name and a name containing only spaces have different legacy browser keys. New identity records preserve that distinction using the optional `empty_name` field; older published blank-name groups retain their existing keys and aliases. A mixed China snapshot exposed this migration bug in the compatibility test and stopped refreshes before downloading data, leaving the live site on November 12 until the November 27 repair. Keep the compatibility test enabled: verify both legacy snapshots without identity fields and the actual published keys and aliases.

The public source provides no account ID. Different names, countries, regions, blank-name transfers, and ambiguous same-name players are not automatically merged. Exact known profiles retain their keys; uncertain transfers receive separate identities to avoid mixing players' histories. Previously split identities cannot be reconstructed from history's hashes alone. Keep `player_identities` when copying or restoring snapshots; deleting it loses the remembered team transitions.

The updater validates every non-empty response before replacing a region. Writes are atomic. If a request fails or returns invalid data, that region's existing snapshot and history remain unchanged. Rank snapshots are recorded at most once every eight hours and retained for 30 days. Node.js generates the sitemap from the validated regional data so country names and canonical paths use the same Unicode-safe normalization as the site build.

Rank comparisons use the real snapshot nearest the requested 8-hour, 24-hour, 7-day, or 30-day baseline, with a maximum distance of four hours (half the collection interval). A missing baseline displays `—`, including after an outage; no ranks are interpolated or backfilled. A valid month baseline can still be used across an intervening outage. Retention keeps one additional snapshot immediately before the 30-day boundary, within eight hours of it, so a valid nearest monthly baseline is not discarded.

Use Python 3.12, which matches the automation workflow:

```bash
python scripts/update_leaderboards.py
```

Update selected regions:

```bash
python scripts/update_leaderboards.py --region europe --region americas
```

Continuously refresh for local inspection:

```bash
python scripts/update_leaderboards.py --watch --interval 30
```

Run the updater tests with:

```bash
python -m unittest discover -s scripts -p "test_*.py"
```

## Automation

- `Refresh leaderboard data` runs at minute 14 of every hour and can also be started manually. It tests the updater, downloads and validates every region, commits changed leaderboard data and the sitemap, and triggers deployment when data changed.
- `Build and deploy GitHub Pages` runs for changes to `master`, manual starts, and successful data refreshes. It installs from `package-lock.json`, runs the frontend tests, creates an optimized build, and deploys it with GitHub Pages.
- Consecutive automated data refreshes are folded into one rolling `Update leaderboard data` commit. A human commit starts a new rolling data commit, so human-authored history is never rewritten. If repository rules prohibit force-pushes, the refresh safely falls back to a normal commit.
- `Clean up automation history` runs weekly and can also be started manually. It keeps seven days of completed refresh/cleanup workflow runs and inactive GitHub Pages deployment records, leaving human-code workflow runs and active deployments untouched.
- `Monitor site publishing` runs after refresh/deployment workflows and hourly at minute 52. It checks the latest completed workflow results, nonempty regional snapshots, both fetch and source timestamps, and a valid sitemap containing the homepage and all four regions. It checks populated HTML, canonical URLs, and indexing directives on the homepage, each region, and one interior pagination page per region when available (at most nine HTML pages). Temporary network, HTTP 429, and server failures retry once before raising an incident. Data more than three hours old raises an incident even if the updater reports success. A bot-created issue mentions and assigns the repository owner, stays open through repeated failures, and closes after recovery. A later incident opens a new issue. GitHub notification delivery uses the owner's notification settings; the workflow runs independently of the local Codex app. Start it manually with `test_notification=true` to send and close a test alert without changing the website. Run `npm run test:monitor` to check the monitor and incident lifecycle locally.

The workflows use the repository-provided `GITHUB_TOKEN`. Google Analytics is optional and is enabled only when the `GA_MEASUREMENT_ID` repository variable is configured. Local builds can use `REACT_APP_GA_MEASUREMENT_ID`.
