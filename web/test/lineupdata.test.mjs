import { test } from 'node:test';
import assert from 'node:assert';
import { pacificDateString } from '../src/lineup/timing.js';

// lineup/data.js reads browser globals; give it just enough of them before importing it.
const store = new Map([['sc_lineup_timing', 'on']]);
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
};
globalThis.window = { socket: { on() {} } };
globalThis.document = { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
globalThis.CytubeNative = window.CytubeNative = {
    httpGet(id) {
        const body = JSON.stringify({ remainingSeconds: 600, playlist: [] });
        setImmediate(() => window.__scHttpResolve(id, { status: 200, body }));
    },
};

const day = (name, date, title) => ({
    day: name, date,
    sections: [{ name: 'Late Show', slug: 'late-show', items: [{ title, year: '1991', akas: [], info: { cleanTitle: title, runtime: 85 } }] }],
});
store.set('sc_lineup_cache_v1', JSON.stringify({
    title: 'Weekend', days: [day('Today', pacificDateString(), 'Zeiram'), day('Unknown', null, 'Phase IV')],
}));

const { getTonightsLineup } = await import('../src/lineup/data.js');

// The generator publishes date: null for films it can't place on a Friday, Saturday or Sunday.
test('getTonightsLineup: a day without a date shows untimed instead of blanking the lineup', async () => {
    const out = await getTonightsLineup();
    const undated = out.days[1].sections[0].items[0];
    assert.strictEqual(undated.cleanTitle, 'Phase IV');
    assert.deepStrictEqual([undated.etaLabel, undated.played, undated.isNowPlaying], ['', false, false]);
    assert.notStrictEqual(out.days[0].sections[0].items[0].etaLabel, ''); // today keeps its timing
});
