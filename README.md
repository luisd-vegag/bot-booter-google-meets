# 🥾 Bot Booter

**Give AI note-taker bots the boot from your Google Meet calls.**

Bot Booter is a Chrome extension that uses Google's on-device Gemini Nano AI to spot AI meeting bots (Otter.ai, Fireflies, Fathom, and others) crashing your calls — then lets you boot them with one click. No regex patterns, no hardcoded lists — pure AI classification running entirely on your device.

---

## 🥾 Key Features

- **AI-Powered Detection** — Uses Chrome's built-in Gemini Nano model to classify participants as bots or humans. No cloud API calls, no API keys, fully on-device.
- **In-Page UI** — All controls live directly inside the Google Meet interface. No popup window needed.
- **Real-Time Monitoring** — Watches for new participants joining and automatically evaluates them.
- **Toast Message Capture** — Catches bot chat messages even when the chat panel is closed, via toast notification interception.
- **Batch Booting** — "Remove N bots" button in the People panel to boot all detected bots at once.
- **Chat Panel Integration** — Bot count badge on the chat header, BOT labels on messages, red avatar rings, and dimmed bot messages.
- **Reclassification** — If a bot sends a message after the initial 30-second window, it gets re-evaluated with the new evidence.
- **Self-Detection** — Automatically identifies the local user to avoid false self-flagging.

---

## Screenshots

> Screenshots coming soon. Place screenshots in `docs/screenshots/`.

| View | Screenshot |
|------|-----------|
| Chat panel with bot labels | `docs/screenshots/chat-panel.png` |
| People panel with BOT badges | `docs/screenshots/people-panel.png` |
| Remove bots button | `docs/screenshots/remove-bots.png` |
| Bot count badge on chat header | `docs/screenshots/chat-badge.png` |

---

## Prerequisites

- **Google Chrome 146+** (Dev or Canary channel, or stable once Gemini Nano ships broadly)
- Gemini Nano on-device model enabled via Chrome flags (see setup below)
- Approximately 1.5 GB disk space for the Gemini Nano model download

---

## 🥾 Getting Started

### Step 1: Enable Chrome Flags

Open `chrome://flags` and configure these two flags:

| Flag | Setting |
|------|---------|
| `#optimization-guide-on-device-model` | **Enabled BypassPerfRequirement** |
| `#prompt-api-for-gemini-nano` | **Enabled** |

> **Heads up:** Select "Enabled BypassPerfRequirement" (not just "Enabled") for the optimization guide flag. This bypasses hardware checks that may prevent the model from loading on some machines.

### Step 2: Relaunch Chrome

Click the **Relaunch** button at the bottom of the flags page, or quit Chrome completely and reopen it.

### Step 3: Download the Gemini Nano Model

1. Open `chrome://components`
2. Find **"Optimization Guide On Device Model"**
3. If the version shows **0.0.0.0**, click **"Check for update"**
4. Wait for the download to complete (this can take a few minutes on first install)

### Step 4: Verify Gemini Nano Is Available

Open Chrome DevTools (F12) on any page and run in the Console:

```js
await LanguageModel.availability()
```

This should return `"available"`. If it returns `"unavailable"`, see the [Gemini Nano troubleshooting guide](docs/SETUP_GEMINI_NANO.md).

### Step 5: Load the Extension

1. Open `chrome://extensions`
2. Enable **Developer mode** (toggle in the top right)
3. Click **Load unpacked**
4. Select the `bot-booter-google-meets` folder

The extension icon will appear in your toolbar. Join a Google Meet call and let Bot Booter do its thing! 🥾

---

## How It Works

### Architecture Overview

The extension has two scripts working together:

- **`content.js`** — Injected into Google Meet pages. Manages all in-page UI, watches for new participants via MutationObserver, captures chat messages and toast notifications, and orchestrates the detection flow.
- **`background.js`** — Service worker that runs the Gemini Nano LanguageModel API (which isn't available in content script contexts). Receives classification requests from the content script and returns bot/human verdicts.

### Detection Flow

```
New participant joins (MutationObserver, debounced 500ms)
  |
  +-- Is this the local user? (self-detection)
  |     YES --> skip
  |     NO  --> continue
  |
  +-- Start 30-second monitoring window
  |     Poll chat every 3s for their first message
  |     Also capture toast notifications (chat panel may be closed)
  |
  +-- Message found within 30s?
  |     YES --> Send name + message to Gemini Nano for classification
  |     NO  --> Send name only to Gemini Nano for classification
  |
  +-- Gemini Nano returns "yes" (bot)?
  |     YES --> flagAsBot() --> update all UI surfaces
  |     NO  --> participant is treated as human
  |
  +-- Late message arrives (after 30s window)?
        --> Reclassify with the new message as evidence
```

### No Regex Patterns

Unlike v1, this version uses **no hardcoded regex patterns**. All classification is done by Gemini Nano, which understands bot naming conventions contextually. This means it can detect new bot services without extension updates.

---

## File Structure

```
bot-booter-google-meets/
+-- manifest.json          # MV3 extension manifest
+-- content.js             # In-page UI + participant monitoring (injected into Meet)
+-- background.js          # Service worker with Gemini Nano AI classification
+-- icons/
|   +-- icon16.png         # Toolbar icon
|   +-- icon48.png         # Extensions page icon
|   +-- icon128.png        # Chrome Web Store icon
+-- docs/
|   +-- ARCHITECTURE.md    # Technical architecture deep-dive
|   +-- SETUP_GEMINI_NANO.md  # Gemini Nano setup + troubleshooting
|   +-- screenshots/       # Screenshot assets
+-- README.md              # This file
```

---

## Known Limitations

- **Host-only removal** — The "Remove" flow simulates UI clicks on Meet's host controls. Only the meeting host can boot participants.
- **Meet DOM selectors may change** — Google frequently updates Meet's DOM structure. CSS class names like `.aops0b`, `.HNucUd`, `.JXChuc` may break with Meet updates.
- **Requires Chrome flags** — Gemini Nano isn't yet enabled by default in stable Chrome. Users must manually enable flags and download the model.
- **No mobile support** — Google Meet on mobile has a completely different DOM structure.
- **Simulated click removal** — Bot removal works by programmatically clicking through Meet's "More options > Remove > Confirm" UI flow, which is inherently fragile.
- **Single-language model** — The Gemini Nano prompt and classification are English-only.

---

## 🥾 Contributing

Contributions are welcome! Here are some ways to help:

1. **Report broken selectors** — If Meet updates its DOM and detection/removal stops working, open an issue with the new DOM structure.
2. **Test with different bots** — Try the extension with various AI note-taker services and report false positives/negatives.
3. **Improve self-detection** — The self-detection heuristics work for most cases but may fail in edge cases.

### Development Workflow

1. Make changes to `content.js` or `background.js`
2. Go to `chrome://extensions`
3. Click the refresh icon on the Bot Booter card
4. Reload your Google Meet tab
5. Check DevTools console for `[MeetBotDetector]` log messages

---

## Acknowledgements

The name "Bot Booter" was coined by [Andrew Voirol](https://github.com/AndrewVoirol). 🥾

---

## License

MIT License. See [LICENSE](LICENSE) for details.
