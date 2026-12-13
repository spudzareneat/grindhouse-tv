/* ==========================================================
   HIDE CHAT IMAGES (phone) -- every chat <img> gets a hidden
   text stand-in as its next sibling. body.sc-hide-images swaps
   the two in CSS (styles/base.css), so toggling is instant both
   ways and a new image never flashes while hiding is on.
========================================================== */
import { getSetting, setSetting } from '../settings/schema.js';
import { isStuck, pinChatToBottom } from './stickbottom.js';

export function standInFor(img) {
    // Auto-embed thumbnails already sit beside the link that was posted.
    if (img.closest('.sc-img-embed')) return null;
    if (img.classList.contains('channel-emote')) {
        return { tag: 'span', text: img.title || img.alt || '[image]' };
    }
    const src = img.src || '';
    if (/^https?:/i.test(src) && !img.closest('a')) return { tag: 'a', text: src, href: src };
    return { tag: 'span', text: '[image]' };
}

export function labelImages(root) {
    root.querySelectorAll('img').forEach(img => {
        if (img.dataset.scStandin) return;
        const standIn = standInFor(img);
        if (!standIn) return;
        img.dataset.scStandin = '1';
        const el = document.createElement(standIn.tag);
        el.className = 'sc-img-standin';
        el.textContent = standIn.text;
        if (standIn.href) {
            el.href = standIn.href;
            el.target = '_blank';
            el.rel = 'noopener noreferrer';
        }
        img.after(el);
    });
}

export function isHidingImages() { return getSetting('hideImages'); }

export function setImagesHidden(hidden) {
    const wasStuck = isStuck(); // read before the reflow changes the scroll height
    setSetting('hideImages', hidden);
    document.body.classList.toggle('sc-hide-images', hidden);
    if (wasStuck) pinChatToBottom();
}

export function initHideImages() {
    // Ask the bridge directly: the isTv const may not be initialised when _scBoot() runs.
    try { if (window.CytubeNative && CytubeNative.isTv && CytubeNative.isTv()) return; } catch (e) {}
    if (document.getElementById('sc-hideimg-btn')) return;

    const btn = document.createElement('button');
    btn.id = 'sc-hideimg-btn';
    btn.className = 'sc-dock-btn';
    btn.type = 'button';
    btn.textContent = '🖼';
    const reflect = (hidden) => {
        btn.classList.toggle('sc-hideimg-active', hidden);
        btn.title = hidden ? 'Show chat images' : 'Hide chat images';
        btn.setAttribute('aria-pressed', String(hidden));
    };
    btn.addEventListener('click', () => {
        const hidden = !isHidingImages();
        setImagesHidden(hidden);
        reflect(hidden);
    });
    document.body.appendChild(btn);

    const hidden = isHidingImages();
    document.body.classList.toggle('sc-hide-images', hidden);
    reflect(hidden);

    const buf = document.getElementById('messagebuffer');
    if (!buf) return;
    new MutationObserver(() => labelImages(buf)).observe(buf, { childList: true, subtree: true });
    labelImages(buf);
}
