# Phone: one-tap hiding of chat images

**Date:** 2026-12-13
**Status:** Awaiting approval

## Intent

In public, the user doesn't want reaction images visible in chat. Hiding them,
and bringing them back, must be quick.

## Goals

- One tap hides every chat image on a phone, animated or still; one tap restores them.
- Messages still make sense: a channel emote shows as its hashtag text, a posted
  picture shows as its link.
- Applies to messages already on screen and to new ones.
- The choice is remembered across app restarts.

## Non-goals

- No change on TV: no button, and nothing is hidden.
- No GIF-only filtering or per-user / per-emote rules.
- The emote picker still shows images, since it only opens on request.
- Video, posters and app artwork are unaffected.

## Approaches

- **A. Button in the floating button row (chosen).** One tap, reachable from the
  video controls. Shortens the seek bar by one button width.
- **B. Button in the chat header.** Leaves the seek bar alone, but the header is
  narrow in landscape and absent in the overlay chat layout.
- **C. Settings checkbox only.** Rejected: too many taps.

## Design

- A new button in the phone's button row, next to the chat-layout and settings
  buttons, lit while images are hidden. It also appears in the chat-only layout.
- "Hidden" covers the chat list in every layout, including subtitle-style chat.
- With hiding on, nothing from the hidden images should flash up or need to be
  downloaded to be read as text.
- With hiding off, chat looks and behaves as it does today, including the
  "Auto-embed image links" setting and per-image bans.
- Mention pop-ups already show text only; they must not show an emote's name twice.

## My calls (say if any are wrong)

- Cast mode gets no button; the remembered choice still applies there.
- Any other image inside a chat message is treated like a posted picture.

## Left to the builder

Icon, internal mechanism, and storage key. Source lives in `web/src/`; the asset
`app/src/main/assets/cytube_mobile.js` is rebuilt from it.

## Verification

Unit tests for the replacement logic, a bundle rebuild, and a check on a real
phone in portrait and landscape.
