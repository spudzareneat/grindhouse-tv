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
