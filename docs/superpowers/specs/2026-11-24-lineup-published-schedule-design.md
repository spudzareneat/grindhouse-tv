# Coming Attractions: published schedule and timing update — Design

*Brainstormed 2026-11-24. Size: small change (a port with a working reference). Reference:
`cytube_tv_interface_script`, `src/pc/modules/tonights-lineup/index.js`, commits `c3f73e1`,
`47c6432`, `7a0dedd`, `ad7bd1a`, `1f2f459`.*

## Intent

Coming Attractions broke when Reddit ended RSS (2026-11-13). Port the userscript's fix to the
app, plus its 2026-10-10 timing changes.

## Goals

- The lineup loads again, from
  `https://raw.githubusercontent.com/spudzareneat/grindhouse-popup-trivia/main/schedule/current.json`.
- The app behaves like the userscript for lineup data, title matching and timing.

**Non-goals:** changing the screen's look or remote controls; showing the file's cast or
certificate on the Now Playing card; Kotlin changes; publishing a release (asked for separately).

**Anti-goals:** showing one film's details on another; a bot failure that blanks or delays the
lineup beyond its timeout.

## Approaches

1. **Fix only** — new source, published info, title matching. Smallest and quickest to release.
2. **Fix plus the 2026-10-10 timing changes** — better late-night and start-time accuracy; more
   to test on the device. **Picked.**

## Design

**Source.** Accept only `schema: 1` with a non-empty `days` array, each day having `sections`.
Any failure keeps the cached schedule, or shows the existing fallback view if there is none.
The Reddit feed code and its tests are removed.

**Film details.** Use an item's `info` when it has a `cleanTitle` and its `imdbId` does not
contradict the item's. Otherwise look the film up as today, trying the title, then each aka,
then the label-stripped variants ("Basement Grindhouse - HauntedWeen" → "HauntedWeen").

**Title matching.** Ignore case and punctuation, treat `&` as "and", and match the title, akas
or label-stripped variants. Empty titles never match.

**Show day.** "Today" rolls over at 6 AM Pacific instead of midnight (day tabs, live timing,
played progress).

**Fetch policy.** A cached weekend that is still current is never refetched. Once it has ended,
retry at most every 2 hours, remembered across relaunches. Consequence: a correction published
mid-weekend does not reach a device that already cached that weekend.

**Up Next queue times.** Only with live timing on and today in the schedule: fetch
`https://bot.420grindhouseserver.com/schedule` once per screen open, alongside the film lookups,
6 s timeout. Ignore it if its room is not the current channel.

- A queue entry of at least 10 minutes that matches a film gives that film its real start time,
  shown to the nearest minute, and marks it not played.
- An unqueued film before a queued one shows no time.
- After the last queued film, up to 4 films are estimated from its real end.
- Any bot failure leaves the existing estimates untouched.

The live timing setting's note mentions the queue. It stays off by default.

## Constraints

- Edit `web/src/**`; rebuild `app/src/main/assets/cytube_mobile.js` with `npm run bundle`.
- Network requests go through the existing `nativeHttpGet` bridge.
- The existing cache key stays; a cache left from the Reddit era is already expired, so it is
  replaced on the first open.

## Verification

Web tests (ported from the userscript's `scripts/test-lineup-*.mjs` cases) and lint, bundle,
debug build, then an on-device check of the lineup screen with live timing on and off.

## Left to the builder

File and function layout within `web/src/lineup/`.
