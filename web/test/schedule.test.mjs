import { test } from 'node:test';
import assert from 'node:assert';
import { LINEUP_SCHEDULE_URL, parsePublishedSchedule, fetchTonightsSchedule, itemMatchesTitle, titleVariants, infoFromItem, lookupItem } from '../src/lineup/schedule.js';

const info = () => ({ imdbId: 'tt0103327', cleanTitle: 'Zeiram', cleanYear: 1991, runtime: 85, genres: ['Action'] });
const item = (over = {}) => ({ title: 'Zeiram', year: '1991', akas: [], imdbId: 'tt0103327', info: info(), ...over });
const doc = () => ({
    schema: 1, fetchedAt: 'x', postId: 't3_1', title: 'Weekend', publishedAt: '2026-11-18T12:00:00+00:00', weekend: {},
    days: [{ day: 'Friday', date: '2026-11-20', sections: [{ name: 'Late Show', slug: 'late-show', items: [item()] }] }],
});
const parse = (d) => parsePublishedSchedule(JSON.stringify(d));
const withSection = (section) => ({ ...doc(), days: [{ day: 'Friday', date: '2026-11-20', sections: [section] }] });

test('parsePublishedSchedule: returns the four fields the lineup reads, items intact', () => {
    const out = parse(doc());
    assert.deepStrictEqual(Object.keys(out).sort(), ['days', 'postId', 'publishedAt', 'title']);
    assert.deepStrictEqual(out.days, doc().days);
});
test('parsePublishedSchedule: rejects unusable files', () => {
    assert.throws(() => parsePublishedSchedule('<html>404</html>'), /JSON/);
    assert.throws(() => parsePublishedSchedule(''), /JSON/);
    assert.throws(() => parse({ ...doc(), schema: 2 }), /schema/);
    assert.throws(() => parse({ ...doc(), days: [] }), /no days/);
    assert.throws(() => parse({ ...doc(), days: 'x' }), /no days/);
    assert.throws(() => parse({ ...doc(), days: [{ day: 'Friday' }] }), /sections/);
    assert.throws(() => parse(withSection({ name: 'A' })), /items/);
    assert.throws(() => parse(withSection({ name: 'A', items: [{ year: '1991' }] })), /title/);
});
test('fetchTonightsSchedule: requests the published file and parses it', async () => {
    let asked;
    const out = await fetchTonightsSchedule(async (url) => { asked = url; return { status: 200, body: JSON.stringify(doc()) }; });
    assert.strictEqual(asked, LINEUP_SCHEDULE_URL);
    assert.strictEqual(out.postId, 't3_1');
});
test('fetchTonightsSchedule: a non-200 response rejects', async () => {
    await assert.rejects(fetchTonightsSchedule(async () => ({ status: 404, body: '' })), /404/);
});

test('itemMatchesTitle: ignores case and punctuation, reads & as and', () => {
    assert.ok(itemMatchesTitle({ title: 'Ms. 45' }, 'Ms 45'));
    assert.ok(itemMatchesTitle({ title: 'Judge & Jury' }, 'judge and jury'));
});
test('itemMatchesTitle: matches akas and label-stripped titles', () => {
    assert.ok(itemMatchesTitle({ title: 'Black Demons', akas: ['Demons 3'] }, 'DEMONS 3'));
    assert.ok(itemMatchesTitle({ title: 'Basement Grindhouse - HauntedWeen' }, 'HauntedWeen'));
});
test('itemMatchesTitle: rejects other and empty titles', () => {
    assert.ok(!itemMatchesTitle({ title: 'Black Demons', akas: ['Demons 3'] }, 'Demons 2'));
    assert.ok(!itemMatchesTitle({ title: '!!!' }, ''));
});
test('titleVariants: the part after a spaced dash, then without its subtitle', () => {
    assert.deepStrictEqual(titleVariants('Monstervision – The Howling III: The Marsupials'),
        ['The Howling III: The Marsupials', 'The Howling III']);
    assert.deepStrictEqual(titleVariants('Spider-Man'), []);
});

test('infoFromItem: serves usable info as a resolved copy', () => {
    const it = item();
    const out = infoFromItem(it);
    assert.deepStrictEqual(out, { ...info(), resolved: true });
    out.genres.push('X');
    assert.deepStrictEqual(it.info, info());
});
test('infoFromItem: takes the item imdbId when info has none', () => {
    assert.strictEqual(infoFromItem(item({ info: { cleanTitle: 'Zeiram' } })).imdbId, 'tt0103327');
});
test('infoFromItem: null for missing, empty or another film\'s info', () => {
    assert.strictEqual(infoFromItem(item({ info: null })), null);
    assert.strictEqual(infoFromItem(item({ info: {} })), null);
    assert.strictEqual(infoFromItem(item({ imdbId: 'tt9999999' })), null);
    assert.strictEqual(infoFromItem(null), null);
});

test('lookupItem: published info needs no lookup', async () => {
    const out = await lookupItem(item(), async () => { throw new Error('should not look up'); });
    assert.strictEqual(out.cleanTitle, 'Zeiram');
});
test('lookupItem: tries title, akas, then variants until one resolves', async () => {
    const tried = [];
    const out = await lookupItem({ title: 'Label - Film', year: '1980', akas: ['Other'] }, async (title) => {
        tried.push(title);
        return { cleanTitle: title === 'Film' ? 'Film' : null };
    });
    assert.deepStrictEqual(tried, ['Label - Film', 'Other', 'Film']);
    assert.strictEqual(out.cleanTitle, 'Film');
});
test('lookupItem: returns the primary result when nothing resolves', async () => {
    const out = await lookupItem({ title: 'A', year: null, akas: ['B'] }, async (title) => ({ cleanTitle: null, from: title }));
    assert.strictEqual(out.from, 'A');
});
