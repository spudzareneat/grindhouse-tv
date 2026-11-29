import { nativeHttpGet } from '../native.js';

/* ==========================================================
   TONIGHT'S LINEUP -- published schedule.
   Reddit ended RSS on 2026-11-13, so the lineup comes from the file the
   grindhouse-popup-trivia generator publishes (schema 1): postId, title,
   publishedAt and days (each with a date, sections and their films). A film
   carries title, year (string), akas, imdbId and usually `info` -- everything
   the cards show, already looked up in lookupMovie()'s own result shape.
========================================================== */
export const LINEUP_SCHEDULE_URL = 'https://raw.githubusercontent.com/spudzareneat/grindhouse-popup-trivia/main/schedule/current.json';

export function parsePublishedSchedule(text) {
    let doc;
    try { doc = JSON.parse(text); } catch (e) { throw new Error('published schedule is not valid JSON'); }
    if (!doc || doc.schema !== 1) throw new Error('published schedule has an unsupported schema: ' + (doc && doc.schema));
    if (!Array.isArray(doc.days) || !doc.days.length) throw new Error('no days in published schedule');
    for (const day of doc.days) {
        if (!day || !Array.isArray(day.sections)) throw new Error('published schedule day without sections: ' + (day && day.day));
        for (const section of day.sections) {
            if (!section || !Array.isArray(section.items)) throw new Error('published schedule section without items on ' + day.day);
            if (!section.items.every(item => item && typeof item.title === 'string')) {
                throw new Error('published schedule film without a title on ' + day.day);
            }
        }
    }
    return { postId: doc.postId, title: doc.title, publishedAt: doc.publishedAt, days: doc.days };
}

// Throws on any failure -- the caller (data.js) keeps its cache or falls back to the
// Now/Next-only view built from live changeMedia data.
export async function fetchTonightsSchedule(get = nativeHttpGet) {
    const res = await get(LINEUP_SCHEDULE_URL, {});
    if (!res || res.status !== 200) throw new Error('published schedule HTTP ' + (res && res.status));
    return parsePublishedSchedule(res.body);
}

// Punctuation is ignored because filename parsing drops it: "Ms..45.[1981].mp4" parses to
// "Ms 45" while the schedule lists "Ms. 45".
function normTitle(s) {
    return (s || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

// Is this schedule item the film called `title`? Checks the title, every aka (the stream
// sometimes plays a film under its aka) and the label-stripped title ("HauntedWeen.1991.mp4"
// vs "Basement Grindhouse - HauntedWeen"). Tolerates items without an `akas` field.
export function itemMatchesTitle(item, title) {
    const t = normTitle(title);
    if (!t) return false;
    if (normTitle(item.title) === t) return true;
    if ((item.akas || []).some(a => normTitle(a) === t)) return true;
    return titleVariants(item.title).some(v => normTitle(v) === t);
}

// Fallback names for a schedule title with an event label in front of a spaced dash
// ("Monstervision – The Howling III: The Marsupials"): the part after the dash, and that
// part minus its subtitle. The title as written is always tried first, since real titles
// have spaced dashes too ("976 – Evil" is 976-EVIL).
export function titleVariants(title) {
    const m = (title || '').match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (!m) return [];
    const out = [m[2].trim()];
    const colon = out[0].match(/^(.+?):\s*.+$/);
    if (colon) out.push(colon[1].trim());
    return out.filter(s => /[A-Za-z0-9]/.test(s));
}

// The item's own `info` as a lookup-shaped copy (the item lives in the cached schedule), or
// null when it has none usable or it belongs to a different film than the item.
export function infoFromItem(item) {
    const info = item && item.info;
    if (!info || !info.cleanTitle) return null;
    if (info.imdbId && item.imdbId && info.imdbId !== item.imdbId) return null;
    return { ...JSON.parse(JSON.stringify(info)), imdbId: info.imdbId || item.imdbId || null, resolved: true };
}

// Published info first; otherwise `lookup` under the title, then each aka, then the
// label-stripped variants, until one resolves. Returns the title's own result if none does.
export async function lookupItem(item, lookup) {
    const fromFile = infoFromItem(item);
    if (fromFile) return fromFile;
    const primary = await lookup(item.title, item.year);
    if (primary.cleanTitle) return primary;
    const names = [item.title, ...(item.akas || [])];
    const tried = new Set([item.title]);
    for (const term of [...names, ...names.flatMap(titleVariants)]) {
        if (tried.has(term)) continue;
        tried.add(term);
        const info = await lookup(term, item.year);
        if (info.cleanTitle) return info;
    }
    return primary;
}
