import { test } from 'node:test';
import assert from 'node:assert';
import { parseBotQueue, fetchBotQueue } from '../src/lineup/botqueue.js';

const doc = (over = {}) => ({ room: '420grindhouse', currentMedia: { seconds: 5626 }, remainingSeconds: 900,
    playlist: [{ media: { title: 'Film.[1980].mp4', seconds: 5400 } }], ...over });
const parse = (d, room = '420Grindhouse') => parseBotQueue(JSON.stringify(d), room, 1000);

test('parseBotQueue: maps the response, room compared case-insensitively', () => {
    assert.deepStrictEqual(parse(doc()), { anchorMs: 1000, remainingSec: 900, playlist: [{ title: 'Film.[1980].mp4', seconds: 5400 }] });
});
test('parseBotQueue: falls back to the current duration when remainingSeconds is absent', () => {
    assert.strictEqual(parse(doc({ remainingSeconds: undefined })).remainingSec, 5626);
});
test('parseBotQueue: ignores a queue with no time remaining', () => {
    assert.strictEqual(parse(doc({ remainingSeconds: 0 })), null);
});
test('parseBotQueue: null for another room, a missing playlist or non-JSON', () => {
    assert.strictEqual(parse(doc(), 'testing'), null);
    assert.strictEqual(parse(doc({ playlist: undefined })), null);
    assert.strictEqual(parseBotQueue('<html>', 'x', 0), null);
});
test('parseBotQueue: a queue title that is not text is read as text', () => {
    const out = parse(doc({ playlist: [{ media: { title: 5, seconds: 5400 } }, null] }));
    assert.deepStrictEqual(out.playlist, [{ title: '5', seconds: 5400 }, { title: '', seconds: 0 }]);
});
test('fetchBotQueue: cache-busts the URL and parses a 200', async () => {
    let asked;
    const out = await fetchBotQueue({ room: '420Grindhouse', now: () => 1000,
        get: async (url) => { asked = url; return { status: 200, body: JSON.stringify(doc()) }; } });
    assert.strictEqual(asked, 'https://bot.420grindhouseserver.com/schedule?t=1000');
    assert.strictEqual(out.remainingSec, 900);
});
test('fetchBotQueue: resolves null on error status, rejection or hang', async () => {
    assert.strictEqual(await fetchBotQueue({ get: async () => ({ status: 500, body: '' }) }), null);
    assert.strictEqual(await fetchBotQueue({ get: async () => { throw new Error('offline'); } }), null);
    assert.strictEqual(await fetchBotQueue({ get: () => new Promise(() => {}), timeoutMs: 20 }), null);
});
