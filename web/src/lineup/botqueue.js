import { nativeHttpGet } from '../native.js';

/* ==========================================================
   TONIGHT'S LINEUP -- Up Next bot queue.
   The channel's community bot serves its queue as JSON: the current item's
   remaining seconds plus every item queued after it with its real duration.
   Fetched once per Lineup screen open, only while live timing is on. Any
   failure resolves null and the caller keeps the estimate model.
========================================================== */
const BOT_SCHEDULE_URL = 'https://bot.420grindhouseserver.com/schedule';
const BOT_TIMEOUT_MS = 6000;

const unavailable = (why) => {
    console.warn('[SC] lineup: Up Next bot queue unavailable, using estimates:', why);
    return null;
};

// The response as { anchorMs, remainingSec, playlist: [{ title, seconds }] }, or null when
// unusable. Only trusted when the bot's room is the channel we're in (`room`). A queue with
// no time remaining is ignored too: it was seen live (2026-11-24) with the current film
// paused, and times anchored on it would be early by that whole film.
export function parseBotQueue(body, room, nowMs) {
    try {
        const d = JSON.parse(body);
        if (!d || !Array.isArray(d.playlist)) return unavailable('no playlist in response');
        if (room && d.room && String(d.room).toLowerCase() !== String(room).toLowerCase()) return null;
        const remainingSec = d.remainingSeconds ?? (d.currentMedia && d.currentMedia.seconds) ?? 0;
        if (!(remainingSec > 0)) return unavailable('no time remaining on the current item');
        return {
            anchorMs: nowMs,
            remainingSec,
            playlist: d.playlist.map((p) => ({
                title: String((p && p.media && p.media.title) || ''),
                seconds: (p && p.media && p.media.seconds) || 0,
            })),
        };
    } catch (e) { return unavailable(e && e.message); }
}

// Never rejects. `timeoutMs` bounds how long the Lineup screen waits on the bot.
export async function fetchBotQueue({ room, get = nativeHttpGet, timeoutMs = BOT_TIMEOUT_MS, now = Date.now } = {}) {
    let timer;
    try {
        const res = await Promise.race([
            get(BOT_SCHEDULE_URL + '?t=' + now(), {}),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), timeoutMs); }),
        ]);
        if (!res || res.status !== 200) return unavailable('HTTP ' + (res && res.status));
        return parseBotQueue(res.body, room, now());
    } catch (e) {
        return unavailable(e && e.message);
    } finally {
        clearTimeout(timer);
    }
}
