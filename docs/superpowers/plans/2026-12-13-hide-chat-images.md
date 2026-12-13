# Hide Chat Images Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A one-tap phone button that swaps every chat image for text, and back.

**Architecture:** Every chat `<img>` gets a hidden text stand-in as its next sibling. A single body class, `sc-hide-images`, flips between images and stand-ins in CSS, so toggling is instant in both directions and new messages never flash an image.

**Tech Stack:** Vanilla JS in `web/src/`, esbuild bundle, `node --test` with hand-rolled DOM fakes (no jsdom).

**Spec:** `docs/superpowers/specs/2026-12-13-hide-chat-images-design.md`

## Global Constraints

- Phone only. On TV there is no button and nothing is hidden.
- Both animated and still images are hidden; a channel emote shows its hashtag text, a posted picture shows its link.
- The choice persists across restarts; default is off.
- With hiding off, chat looks and behaves as today (including auto-embed and per-image bans).
- Cast mode has no button but honors the stored choice. The emote picker is untouched.
- Never edit `app/src/main/assets/cytube_mobile.js` by hand; rebuild with `cd web && npm run bundle`.
- Work on branch `feat/hide-chat-images`. Do not push. Leave `.vscode/` untracked.
- Baseline: `npm test` has one failure before this work (`getTonightsLineup: a day without a date shows untimed instead of blanking the lineup`). It is out of scope; no new failures allowed.

## Review Focus

- Emote with no `title` and no `alt`: shows `[image]`, not an empty gap.
- The observer re-runs after inserting a stand-in: no duplicate stand-ins.
- An image already wrapped in a link: stand-in is a `span`, never a link inside a link.
- A `data:` URL image: shows `[image]`, not thousands of characters.
- Toggling while reading backlog: the chat does not jump to the bottom.

---

### Task 1: Stand-ins and the hidden state

**Files:**
- Create: `web/src/chat/hideimages.js`, `web/test/hideimages.test.mjs`
- Modify: `web/src/settings/schema.js` (DEFS), `web/src/styles/base.css`, `web/src/cards/subtitles.js:74-80`, `web/src/chat/modes.js:255-256`

**Interfaces:**
- Consumes: `getSetting`/`setSetting` (`settings/schema.js`), `isStuck`/`pinChatToBottom` (`chat/stickbottom.js`).
- Produces:
  - setting `hideImages: { key: 'sc_hide_images', type: 'onbool', def: false }`
  - `standInFor(img): { tag: 'a'|'span', text: string, href?: string } | null`
  - `labelImages(root: Element): void`
  - `isHidingImages(): boolean`
  - `setImagesHidden(hidden: boolean): void`

- [ ] **Step 1: Write the failing tests** in `web/test/hideimages.test.mjs`

```js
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
```

- [ ] **Step 2: Run** `cd web && node --test test/hideimages.test.mjs`. Expected: FAIL, module not found.

- [ ] **Step 3: Implement `web/src/chat/hideimages.js`** with the signatures above.
  - `labelImages` marks each handled image with `img.dataset.scStandin = '1'`. Link stand-ins get `target="_blank"` and `rel="noopener noreferrer"`.
  - `setImagesHidden` stores the setting, toggles `sc-hide-images` on `<body>`, then calls `pinChatToBottom()` only if `isStuck()` was true.
  - Add the `hideImages` entry to `DEFS`.

- [ ] **Step 4: Add CSS to `base.css`**

```css
.sc-img-standin { display: none !important; }
body.sc-hide-images .sc-img-standin { display: inline !important; }
body.sc-hide-images #messagebuffer img,
body.sc-hide-images #sc-subtitles-overlay img,
body.sc-hide-images .sc-img-embed { display: none !important; }
body.sc-hide-images #messagebuffer a[data-sc-embedded],
body.sc-hide-images #sc-subtitles-overlay a[data-sc-embedded] { display: inline !important; }
```

- [ ] **Step 5: Cover the two places that copy messages.** In `extractSubtitleLine`, call `labelImages(clone)` before the existing element removal. In the mention toast, add `.sc-img-standin` to the removed selector so its text is unchanged from today.

- [ ] **Step 6: Run** `cd web && npm test`. Expected: all new tests pass; only the baseline failure.

- [ ] **Step 7: Commit** (first create the branch; include the spec and this plan)

```bash
git switch -c feat/hide-chat-images
git add docs/superpowers web/src web/test/hideimages.test.mjs
git commit -m "feat: text stand-ins for hidden chat images"
```

### Task 2: The button

**Files:**
- Modify: `web/src/chat/hideimages.js`, `web/src/chrome/dock.js:19`, `web/src/settings.js` (near line 1456), `web/src/styles/base.css`, `web/src/styles/tv.css`
- Test: `web/test/hideimages.test.mjs`, `web/test/dock.test.mjs`
- Rebuild: `app/src/main/assets/cytube_mobile.js`

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces: `initHideImages(): void`; button `#sc-hideimg-btn`; active class `sc-hideimg-active`.

- [ ] **Step 1: Write the failing tests**
  - `dock.test.mjs`, `layoutDock: hide-images button sits right after settings`: with chatmode, settings, hideimg and cast present, their `--sc-dock-slot` values are `'0'`, `'1'`, `'2'`, `'3'` and `--sc-dock-count` is `'4'`.
  - `hideimages.test.mjs`, `initHideImages: does nothing on TV`: with `window.CytubeNative.isTv = () => true` and stored `sc_hide_images = 'on'`, no element is appended and `sc-hide-images` is not added to `<body>`.

- [ ] **Step 2: Run** `cd web && node --test test/dock.test.mjs test/hideimages.test.mjs`. Expected: the two new tests FAIL.

- [ ] **Step 3: Implement**
  - `DOCK_ORDER`: insert `'sc-hideimg-btn'` after `'sc-settings-btn'`.
  - `initHideImages`: return on TV, asking the bridge directly as `addCastButton` does. Otherwise, once: append a `.sc-dock-btn` button (`🖼`) to `<body>`, apply the stored state, run `labelImages` on `#messagebuffer`, and observe it (`childList`, `subtree`). Click flips the state. The title and `aria-pressed` reflect it: `Hide chat images` / `Show chat images`.
  - `settings.js`: call `initHideImages()` before the `layoutDock()` that follows `initDesyncButton()`.

- [ ] **Step 4: Style `#sc-hideimg-btn`**
  - `base.css`: same shape and colors as `#sc-desync-btn`, including the amber active style for `.sc-hideimg-active`. No width or height on the bare id (`.sc-dock-btn` owns size).
  - `tv.css`: add it to the opacity transition list near line 26, the `sc-pip` hide list and the `sc-cast` hide list. In chat-only layout, give it the same rules as `#sc-settings-btn` with `right: 92px`.

- [ ] **Step 5: Run** `cd web && npm test && npm run lint && npm run bundle`. Expected: only the baseline test failure, no new lint errors, `bundled OK`.

- [ ] **Step 6: Build** with `JAVA_HOME` set to Android Studio's JBR: `./gradlew assembleDebug`. Expected: `BUILD SUCCESSFUL`.

- [ ] **Step 7: Check on a real phone**, portrait and landscape. If none is attached, report this step as not done.
  - Tap hides emotes and posted pictures already on screen; tap again restores them.
  - New messages arrive as text while hidden, with no flash.
  - The state survives an app restart.
  - Overlay, subtitle and chat-only layouts honor it.
  - With backlog scrolled up, toggling does not jump to the bottom.
  - The seek bar is still usable with all buttons showing.

- [ ] **Step 8: Commit**

```bash
git add web/src web/test app/src/main/assets/cytube_mobile.js
git commit -m "feat: one-tap button to hide chat images on phones"
```
