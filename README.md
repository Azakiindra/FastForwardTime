# FastForward Timer

A Manifest V3 Chrome extension that speeds up webpage countdown timers, page clocks, and pre-roll video ads with per-site controls.

## Demo

![FastForward Timer demo 1](./5cf968a1-21c6-456f-a546-9e2a246fe39d.gif)

![FastForward Timer demo 2](./d7ea3537-b53b-49bf-a21f-674369d40f78.gif)

## Features

- Speed multipliers: `2x`, `5x`, `10x`, and `Instant` (`50x` for timers and clocks, capped at `16x` for HTML5 video playback).
- Operation modes: `Whitelist` (runs only on added hostnames) and `Aggressive` (runs everywhere except blacklisted hostnames).
- Timer interception: scales `setTimeout` and `setInterval` delays (`>= 25ms`, down to a `4ms` floor) and reschedules active timers when settings change.
- Clock acceleration: optional scaling for `Date.now()`, `new Date()`, `performance.now()`, and `requestAnimationFrame` timestamps.
- Video ad acceleration: detects ad `<video>` elements inside common ad SDK frames, ad-state player containers, and ad-badged cards, speeds up playback (up to `16x`), mutes audio while the ad plays, and restores original playback rate and mute state afterward or when disabled.
- Auto-click skip: optional observer that clicks visible Skip, Continue, Close, and Get Link controls when enabled, including elements inside open Shadow DOM trees.
- Local daily counter: tracks how many pages or ads were accelerated per day in `chrome.storage.local`.

## Installation

1. Clone or download this repository.
2. Open `chrome://extensions` in Chrome or a Chromium-based browser.
3. Enable Developer mode.
4. Click Load unpacked and select the project directory.

## Project Structure

- `manifest.json`: Extension manifest (MV3), permissions, and content script definitions.
- `page-context.js`: Runs in the `MAIN` world at `document_start` to wrap timers, clocks, and ad video elements.
- `content-script.js`: Runs in the isolated world to resolve the top-frame hostname, sync storage settings to the page, and handle auto-click.
- `background.js`: Service worker that initializes default settings and serializes daily stat updates.
- `popup.html`, `popup.js`, `popup.css`: Extension popup interface and settings management.

## Permissions

- `storage`: Stores extension settings, site lists, and daily stats locally.
- `activeTab`: Reads the active tab hostname in the popup UI.
- Content scripts on `<all_urls>`: Required so timer wrappers can initialize at `document_start` when a site is active. When disabled or not active for a site, clocks, animation frames, observers, and video elements run unmodified.

## Limitations

- Server-side countdown checks cannot be bypassed from the browser.
- Some video players or ad SDKs may block or ignore `playbackRate` modifications.
- Browser internal pages (`chrome://`, `edge://`, `about:`) cannot be modified.
