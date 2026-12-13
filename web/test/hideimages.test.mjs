import { test } from 'node:test';
import assert from 'node:assert';
import { standInFor, labelImages } from '../src/chat/hideimages.js';

function fakeImg({ emote = false, title = '', alt = '', src = '', inEmbed = false, inLink = false } = {}) {
    const added = [];
    return {
        title, alt, src, dataset: {}, added,
        classList: { contains: (c) => emote && c === 'channel-emote' },
        closest: (sel) => ((inEmbed && sel === '.sc-img-embed') || (inLink && sel === 'a') ? {} : null),
        after: (node) => added.push(node),
    };
}

test('standInFor: emote shows its code', () => {
    assert.deepStrictEqual(standInFor(fakeImg({ emote: true, title: '#facepalm', src: 'https://x/y.gif' })),
        { tag: 'span', text: '#facepalm' });
});
test('standInFor: emote with no title or alt shows [image]', () => {
    assert.deepStrictEqual(standInFor(fakeImg({ emote: true })), { tag: 'span', text: '[image]' });
});
test('standInFor: any other image shows its link', () => {
    assert.deepStrictEqual(standInFor(fakeImg({ src: 'https://x/y.jpg' })),
        { tag: 'a', text: 'https://x/y.jpg', href: 'https://x/y.jpg' });
});
test('standInFor: image already inside a link is not nested in another', () => {
    assert.deepStrictEqual(standInFor(fakeImg({ src: 'https://x/y.jpg', inLink: true })),
        { tag: 'span', text: '[image]' });
});
test('standInFor: data: URL shows [image]', () => {
    assert.deepStrictEqual(standInFor(fakeImg({ src: 'data:image/gif;base64,AAAA' })),
        { tag: 'span', text: '[image]' });
});
test('standInFor: auto-embed thumbnails get none (their link is already there)', () => {
    assert.strictEqual(standInFor(fakeImg({ src: 'https://x/y.jpg', inEmbed: true })), null);
});
test('labelImages: adds one stand-in per image, even when run twice', () => {
    globalThis.document = { createElement: (tag) => ({ tag }) };
    const img = fakeImg({ emote: true, title: '#lol' });
    const root = { querySelectorAll: () => [img] };
    labelImages(root);
    labelImages(root);
    assert.strictEqual(img.added.length, 1);
    assert.strictEqual(img.added[0].textContent, '#lol');
    assert.strictEqual(img.added[0].className, 'sc-img-standin');
});

test('initHideImages: does nothing on TV', async () => {
    const appended = [];
    const bodyClasses = [];
    globalThis.window = { CytubeNative: { isTv: () => true } };
    globalThis.CytubeNative = globalThis.window.CytubeNative;
    globalThis.localStorage = { getItem: () => 'on', setItem: () => {} };
    globalThis.document = {
        getElementById: () => null,
        createElement: () => ({ dataset: {}, classList: { toggle() {} }, setAttribute() {}, addEventListener() {} }),
        body: { appendChild: (n) => appended.push(n), classList: { toggle: (c) => bodyClasses.push(c) } },
    };
    const { initHideImages } = await import('../src/chat/hideimages.js');
    initHideImages();
    assert.deepStrictEqual(appended, []);
    assert.deepStrictEqual(bodyClasses, []);
});
