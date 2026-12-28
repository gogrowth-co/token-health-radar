# Design audit rig (2026-12-27)

Checks every public screen at seven widths (360, 390, 768, 1024, 1280, 1440, 1920) against the six layout rules of the
Cobalt Signal look (`src/index.css` header): font sizes per screen, spacing off the 4/8 px grid, tap targets under 40 px
on phones, sideways scroll, plus a fold and a full-page screenshot of each.

    npx vite --port 5391 --strictPort                      # the app, from this checkout
    node design/tools/audit/capture.mjs <out> --primary dark   # 27 screens x 7 widths, the other theme at 390 and 1440
    node design/tools/audit/capture.mjs <out> --only scan-result --sizes 390,1440 --theme dark

It never runs a scan and never writes to production: `run-token-scan` is held and every non-GET call to the database is
aborted. The browser goes through Manga OS `ops/lib/no_analytics.cjs` and the consent cookie is set to deny, so no tag
counts it as a visitor. Playwright is taken from the marketing workspace. Paths in the scripts are this Mac's.
`stats.py` and `build_report.py` compare two capture folders named `before` and `after`.
Not covered: signed-in screens (there is no test login).
