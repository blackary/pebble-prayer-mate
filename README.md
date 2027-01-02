# Prayer Path — PrayerMate for Pebble

Bring your [PrayerMate](https://www.prayermate.net/) prayer lists to your Pebble smartwatch. One subject at a time, at your own pace — right from your wrist.

## Features

- **Import from PrayerMate** — Load your PrayerMate JSON export via the Pebble phone app's settings page
- **Three daily modes**:
  - **Rotate** subjects each day (configure how many per group), reading their permanent cards and one card from each stack
  - **All subjects** — each subject every day, still rotating its stacks
  - **Handpick** today's list manually
- **Read on your wrist** — Scroll through every card of a subject, advance to the next subject, or go back
- **Offline caching** — The current page stays on the watch even when disconnected from your phone
- **Private** — No server, no account, no upload. Everything stays on your phone and watch
- **Multiple Pebble platforms** — Works on aplite, basalt, chalk, diorite, emery, flint, and gabbro

## Controls

| Button | Action |
|--------|--------|
| **UP / DOWN** | Scroll through all cards in the current subject |
| **SELECT** | Next subject |
| **Hold UP** | Previous subject |
| **Hold SELECT** | Reconnect to phone |

## Quick Start

### Prerequisites

- [Pebble SDK](https://developer.rebble.io/) (installed automatically with the Pebble tool)
- Python 3, Node.js
- The Pebble mobile app on your phone (via [Rebble](https://rebble.io/) or the app store)

### Build

```bash
# Install dependencies
npm install

# Build the app (generates config HTML, then compiles for all platforms)
npm run build
```

The built app is at `build/prayer-path.pbw` (after renaming, or `build/pebble watch projects.pbw`).

### Install on your watch

**Via the Pebble mobile app (easiest):**
1. Copy the `.pbw` file to your phone
2. Open it with the Pebble app
3. It will install to your watch

**Via the pebble tool (developer):**
```bash
npm run deploy
```

**Via Android (ADB):**
```bash
adb push build/pebble\ watch\ projects.pbw /sdcard/
# Then open it with the Pebble app on your phone
```

### Setup on your phone

1. Open the Pebble app on your phone
2. Find Prayer Path in your app list
3. Tap **Settings** (or the gear icon)
4. Choose your PrayerMate JSON export file
5. Select your daily mode and preferences
6. Tap **Save to Pebble**

### Web Preview (for testing without a Pebble)

The same import/configuration UI is available as a standalone web page:

**Live on GitHub Pages:** [https://blackary.com/pebble-prayer-mate/](https://blackary.com/pebble-prayer-mate/)

Or run it locally:

```bash
npm run preview
```

Then open http://localhost:8080 in your browser.

This gives you the same import/configuration screen without needing a watch. You can upload a PrayerMate JSON export, tweak settings, and download a snapshot of today’s selected cards (without future stack rotation) — all client-side, nothing leaves your browser.

## Project Structure

```
├── src/
│   ├── c/main.c              # Pebble C watch app
│   └── pkjs/
│       ├── index.js           # PebbleKit JS phone companion
│       ├── core.js            # Shared core logic (parsing, sessions, pagination)
│       └── config-html.js     # Embedded HTML config page
├── web/                       # Standalone web preview (same config UI)
│   ├── index.html
│   ├── core.js
│   └── app.js
├── scripts/
│   └── embed-config.js        # Build script: embeds web UI into config-html.js
├── tests/
│   ├── core.test.js           # Core logic tests
│   └── companion.test.js      # Phone companion integration tests
├── fixtures/
│   └── example.json           # Sample PrayerMate export for testing
├── wscript                    # Pebble waf build configuration
└── package.json
```

## Running Tests

```bash
npm test
```

All tests run in Node.js — no watch or SDK needed.

## How It Works

1. **PrayerMate Export** — PrayerMate can export your prayer lists as JSON (Settings → Export data). The export contains categories, subjects (people/topics), and cards (individual prayer points).

2. **Import & Normalize** — The config page parses the JSON, filters out archived/hidden items, and presents your library for review.

3. **Daily Session** — Based on your mode and settings, a daily list of prayers is generated. The rotation mode cycles through subjects, retaining the PrayerMate list, subject and card ordering. Every permanent card is included; cards sharing an exported stackGroup rotate one at a time in stackOrder. Where the backup records prior prayer history, the first visit uses today’s last-prayed card (or the next card if last prayed before today). Later scheduled visits advance one place. Each subject with multiple independent stacks gets one card from each. The imported library is private and independent of subsequent PrayerMate phone sessions. Reimport the original PrayerMate JSON after upgrading from older versions, since they discarded stack metadata. The daily quota counts subjects, not cards. All cards selected for the subject are stacked in one scrollable view. SELECT moves to the next subject; DOWN and UP continue through long subjects across message boundaries. Upgrading retains fully completed subjects and restarts any unfinished subject from the top.

4. **Watch Experience** — The Pebble C app displays one subject at a time with scrollable stacked cards. The phone companion manages the session state and paginates long subjects to fit the 900-byte message limit.

5. **Progress Persistence** — Your current position is saved on the phone (localStorage) and the current page is cached on the watch. If you disconnect, the last page stays visible.

## PrayerMate stack format

PrayerMate describes how [prayer packs advance when a subject is prayed for](https://blog.prayermate.net/en/prayermate-multicard-update-797f2be2f485/). The export fields used here (ordering, stackGroup, stackOrder, lastPrayed, seenCount) are corroborated by the public [PrayerMate export schema](https://github.com/jamesdoc/prayermate-utils/blob/main/schemas.ts) and [backup editor types](https://github.com/dowens76/PrayerMate-list-editor/blob/main/src/types/prayermate.ts). Scheduling is local to the watch, not live-synced to the phone app.

## License

Personal project.
