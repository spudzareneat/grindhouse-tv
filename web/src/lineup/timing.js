/* ==========================================================
   TONIGHT'S LINEUP — timing/ETA model.
   Precision decays honestly the further out an estimate is: 'exact' (current
   feature's remaining runtime + one learned bumper gap), 'approx' (further out,
   compounding uncertainty), 'late' (tail of the night — running order only).
========================================================== */

// hour24/minute describe a local wall-clock time already computed by the caller
// (kept as plain numbers, not a Date, so this stays pure and timezone-independent).
export function formatEta(hour24, minute, precision) {
    if (precision === 'late') return 'LATE';
    const period = hour24 >= 12 ? 'PM' : 'AM';
    let h = hour24 % 12;
    if (h === 0) h = 12;
    const mm = String(minute).padStart(2, '0');
    const prefix = precision === 'approx' ? '~' : '≈';
    return `${prefix} ${h}:${mm} ${period}`;
}

// Running median of observed bumper-gap durations (seconds) between features,
// used both to refine tonight's remaining ETAs and as the cold-start default for
// future nights (per the vision doc's "persist the learned gap" note).
export function medianGapSeconds(observedGaps) {
    if (!observedGaps.length) return null;
    const sorted = [...observedGaps].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Friendly display rounding for an ETA instant: these are guesses, so don't show
// oddly-specific minutes. 'approx' floors to the previous quarter-hour (4:39 -> 4:30);
// 'exact' has a real live anchor behind it, so it only snaps to the nearest 5 minutes;
// 'queue' is walked from the Up Next bot's real queued durations, so the nearest minute.
// A displayed time must never already be in the past (it reads as broken -- seen live
// when a long bumper block pushed the walk behind the clock), so anything that rounds
// to before `nowMs` clamps up to the next grid point at-or-after now instead. Epoch
// flooring lands on local :00/:15/:30/:45 because real UTC offsets are 15-min multiples.
export function roundEtaMs(etaMs, precision, nowMs) {
    const grid = precision === 'queue' ? 60000 : precision === 'exact' ? 5 * 60000 : 15 * 60000;
    const round = precision === 'exact' || precision === 'queue' ? Math.round : Math.floor;
    const rounded = round(etaMs / grid) * grid;
    if (nowMs != null && rounded < nowMs) return Math.ceil(nowMs / grid) * grid;
    return rounded;
}

export const MAX_ESTIMATED_AHEAD = 4; // live-anchored: how many upcoming films past "now" get ETAs
const MAX_PRE_SHOW = 3;        // projection-only: how many films get a "starts around then" guess

// Per-film played/now-playing/ETA model for one day of the lineup. Pure -- every
// input is a number/array so the whole branch tree is unit-testable without the
// socket/DOM state data.js feeds it from. Returns one entry per film (same order):
//   { played, isNowPlaying, etaMs: epoch-ms | null, precision: 'exact' | 'approx' }
// (mergeQueueEstimates below may later upgrade queued films to precision 'queue')
// Estimates degrade honestly by evidence quality: a confirmed now-playing film gives
// the next film an 'exact' ETA; a bumper anchor or the noon-Pacific clock projection
// only ever supports 'approx'.
//
// The gap immediately before a film is section-aware: `sectionOf[idx]` is that film's
// section index, and a transition where it differs from `sectionOf[idx - 1]` (crossing
// into a new named block, e.g. "Funky Cheese Friday" -> "Grindhouse-A-Go-Go") uses
// `crossSectionGapSeconds` instead of `sameSectionGapSeconds` -- live 2026-07-17/18
// observation showed section breaks run a whole separate bumper reel (several short
// clips back to back), not one bumper gap, so a single pooled gap badly underestimated
// exactly these transitions. `sectionOf` is optional; omitting it treats every film as
// one section (every gap is "same-section").
export function makeGapMsFor(sectionOf, sameSectionGapSeconds, crossSectionGapSeconds) {
    return (idx) => {
        const crossing = sectionOf && idx > 0 && idx < sectionOf.length
            && sectionOf[idx] !== sectionOf[idx - 1];
        return (crossing ? crossSectionGapSeconds : sameSectionGapSeconds) * 1000;
    };
}

export function estimateDayItems({
    nowMs, anchorMs, runtimesMin, sectionOf, sameSectionGapSeconds, crossSectionGapSeconds,
    dayStatus, currentIndex, remainingSec, furthestPlayedIndex, bumperStartMs,
}) {
    const gapMsFor = makeGapMsFor(sectionOf, sameSectionGapSeconds, crossSectionGapSeconds);
    const runtimeMs = (i) => (runtimesMin[i] ? runtimesMin[i] * 60000 : 0);
    // A film with no TMDB runtime match contributes zero minutes to the walk, which
    // would otherwise make the NEXT film's ETA silently identical to this one's (seen
    // live on the Grindhouse-A-Go-Go section 2026-07-17). Once an unknown-runtime film
    // enters the walk, every ETA past it is built on a genuinely unknown gap -- more
    // honest to withhold those than show a confident-looking guess, so `confident`
    // latches false once tripped and every later film in this branch goes blank.
    const runtimeUnknown = (i) => runtimesMin[i] == null;
    const blank = { played: false, isNowPlaying: false, etaMs: null, precision: 'approx' };

    if (dayStatus === 'past') {
        return runtimesMin.map(() => ({ ...blank, played: true }));
    }

    // Clock projection from the noon anchor: each film's start/end if the night ran
    // exactly to schedule. Used for future days, today's pre-show, and joined-late.
    const projected = [];
    let cursor = anchorMs;
    runtimesMin.forEach((_, i) => {
        projected.push({ startMs: cursor, endMs: cursor + runtimeMs(i) });
        cursor += runtimeMs(i) + gapMsFor(i + 1);
    });

    if (dayStatus === 'today' && currentIndex >= 0) {
        // Live anchor: walk forward from the current film's remaining runtime. remainingSec is
        // null when the duration isn't known yet (e.g. the WebView reloaded mid-film, before the
        // next changeMedia arrives) -- treat that as "no live data" rather than letting it read
        // as 0 (which would otherwise mean "wrapping up right now" and anchor the next film's ETA
        // to nowMs+gap, a confident-looking but bogus guess -- confirmed live 2026-07-19 on the
        // sibling userscript).
        let cumulative = remainingSec != null ? Math.max(0, remainingSec) * 1000 : 0;
        let confident = remainingSec != null;
        return runtimesMin.map((_, idx) => {
            if (idx === currentIndex) return { ...blank, isNowPlaying: true };
            if (idx < currentIndex || idx <= furthestPlayedIndex) return { ...blank, played: true };
            const offset = idx - currentIndex;
            cumulative += gapMsFor(idx);
            const withEta = offset <= MAX_ESTIMATED_AHEAD && confident
                ? { ...blank, etaMs: nowMs + cumulative, precision: offset === 1 ? 'exact' : 'approx' }
                : { ...blank };
            if (runtimeUnknown(idx)) confident = false;
            cumulative += runtimeMs(idx);
            return withEta;
        });
    }

    if (dayStatus === 'today' && furthestPlayedIndex >= 0) {
        // Bumper between films (or a title we failed to match): the furthest observed
        // film has finished; keep estimating from when the unmatched item started.
        let cumulative = (bumperStartMs != null ? bumperStartMs : nowMs) + gapMsFor(furthestPlayedIndex + 1);
        let confident = true; // the bumper/now anchor itself is live data, always trusted
        return runtimesMin.map((_, idx) => {
            if (idx <= furthestPlayedIndex) return { ...blank, played: true };
            const offset = idx - furthestPlayedIndex;
            const withEta = offset <= MAX_ESTIMATED_AHEAD && confident ? { ...blank, etaMs: cumulative } : { ...blank };
            if (runtimeUnknown(idx)) confident = false;
            cumulative += runtimeMs(idx) + gapMsFor(idx + 1);
            return withEta;
        });
    }

    // No observation at all: future day, today's pre-show, or joined-late today.
    // Gray by projected end; guess starts for the next MAX_PRE_SHOW unstarted films.
    // A film straddling `now` is left unmarked -- probably playing, but unconfirmed.
    let guesses = 0;
    let confident = true;
    return runtimesMin.map((_, idx) => {
        const p = projected[idx];
        if (dayStatus === 'today') {
            if (p.endMs < nowMs) return { ...blank, played: true };
            if (p.startMs <= nowMs) return { ...blank }; // straddling now: probably playing, unconfirmed
        }
        if (guesses < MAX_PRE_SHOW && confident) {
            guesses++;
            if (runtimeUnknown(idx)) confident = false;
            return { ...blank, etaMs: p.startMs };
        }
        return { ...blank };
    });
}

// Up Next bot queue -> real start times. The queue (see botqueue.js) lists everything
// after the current item with its real file duration -- bumpers, commercials, trailers and
// features alike -- so walking it gives true start instants instead of runtimes plus a
// learned median gap. Returns one entry per schedule item: { startMs, endMs } if that film
// is queued, else null. A queue entry only counts as a feature when it runs at least
// minFeatureSeconds (so "Hellraiser (1987) Trailer" can't claim Hellraiser's slot), and
// claims the first still-unclaimed schedule item it matches (reruns fill in order).
export function queueTimesFor(items, queue, titleOf, matches, minFeatureSeconds) {
    const out = items.map(() => null);
    if (!queue || !Array.isArray(queue.playlist)) return out;
    let cursor = queue.anchorMs + Math.max(0, Number(queue.remainingSec) || 0) * 1000;
    for (const entry of queue.playlist) {
        const sec = Math.max(0, Number(entry.seconds) || 0);
        if (sec >= minFeatureSeconds) {
            const title = titleOf(entry.title || '');
            const idx = title ? items.findIndex((item, i) => out[i] === null && matches(item, title)) : -1;
            if (idx !== -1) out[idx] = { startMs: cursor, endMs: cursor + sec * 1000 };
        }
        cursor += sec * 1000;
    }
    return out;
}

// Overlays queueTimesFor onto estimateDayItems' guesses. The queue is authoritative for
// anything it lists: a queued film gets its real start (precision 'queue') and is by
// definition not played yet. A film missing from the queue but sitting before a queued one
// has no trustworthy time (a title we failed to match, or pulled from tonight), so its guess
// is dropped rather than contradicting its neighbors. Past the last queued film the guess
// model resumes from that film's real end: up to maxAhead films, latching off after an
// unknown runtime. With nothing queued for this day the estimates come back untouched.
export function mergeQueueEstimates(estimates, queueTimes, { runtimesMin, gapMsFor, maxAhead }) {
    let lastQueued = -1;
    queueTimes.forEach((q, i) => { if (q) lastQueued = i; });
    if (lastQueued === -1) return estimates;
    let cursor = queueTimes[lastQueued].endMs;
    let confident = true;
    return estimates.map((est, idx) => {
        if (est.isNowPlaying) return est;
        const q = queueTimes[idx];
        if (q) return { ...est, played: false, etaMs: q.startMs, precision: 'queue' };
        if (idx < lastQueued) return { ...est, etaMs: null };
        cursor += gapMsFor(idx);
        const withEta = idx - lastQueued <= maxAhead && confident
            ? { ...est, played: false, etaMs: cursor, precision: 'approx' }
            : { ...est, etaMs: null };
        if (runtimesMin[idx] == null) confident = false;
        cursor += (runtimesMin[idx] || 0) * 60000;
        return withEta;
    });
}

// Pacific-timezone offset (minutes, e.g. -420 during PDT / -480 during PST) of the
// UTC instant `d`. Noon is never within a couple hours of a DST transition (those
// happen at 2am local), so a single read-back is safe — no iteration needed.
function pacificOffsetMinutes(d) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Los_Angeles', hour12: false,
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(d);
    const get = (t) => parts.find(p => p.type === t).value;
    const hour = parseInt(get('hour'), 10) % 24; // Intl can render midnight as "24"
    const asUTC = Date.UTC(+get('year'), +get('month') - 1, +get('day'), hour, +get('minute'), +get('second'));
    return (asUTC - d.getTime()) / 60000;
}

// The UTC instant that is Noon Pacific on the given 'YYYY-MM-DD' calendar date — the
// per-day showtime anchor ("Showtime starts each day at about Noon PST"), used as the
// walk-forward start point for whichever day is selected, not just Friday.
export function dayAnchorPacific(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const guess = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const offsetMinutes = pacificOffsetMinutes(guess);
    return new Date(guess.getTime() - offsetMinutes * 60000);
}

// The current SHOW day as a Pacific 'YYYY-MM-DD' — used to pick the default day tab
// (isToday), to decide whether "now playing" should even be searched for, and to key
// the persisted played-progress. A night's lineup runs from noon until roughly 5 AM,
// so the show day rolls over at 6 AM Pacific, not midnight: at 1 AM Sunday,
// Saturday's late films are still "today".
const DAY_ROLLOVER_HOUR = 6;
export function pacificDateString(now = new Date()) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/Los_Angeles', hourCycle: 'h23',
        year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
    }).formatToParts(now);
    const get = (t) => parseInt(parts.find(p => p.type === t).value, 10);
    // Calendar arithmetic on a UTC date so month/year boundaries roll correctly.
    const d = new Date(Date.UTC(get('year'), get('month') - 1, get('day')));
    if (get('hour') < DAY_ROLLOVER_HOUR) d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

// True once a cached schedule's own weekend has fully elapsed. The published schedule
// describes the upcoming Fri-Sun, so once Sunday's date is in the past there is a newer
// one due -- a date-driven signal rather than a fetch-age timer.
export function scheduleExpired(sched, todayStr = pacificDateString()) {
    const lastDate = sched.days.reduce((max, d) => (d.date && d.date > max ? d.date : max), '');
    return !lastDate || todayStr > lastDate;
}

const EXPIRED_RETRY_MS = 2 * 60 * 60 * 1000;

// Whether data.js should fetch again over a cached schedule: never while its weekend is
// current; once it has ended, at most every EXPIRED_RETRY_MS (the next one may not be
// published yet).
export function shouldRefetch(sched, lastAttemptMs, nowMs) {
    return scheduleExpired(sched, pacificDateString(new Date(nowMs))) && nowMs - lastAttemptMs >= EXPIRED_RETRY_MS;
}
