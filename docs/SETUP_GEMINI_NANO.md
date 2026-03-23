# 🥾 Gemini Nano Setup Guide

This guide covers everything you need to get Chrome's built-in Gemini Nano model working for Bot Booter.

---

## What Is Gemini Nano?

Gemini Nano is Google's smallest AI model, designed to run entirely on-device inside Chrome. It powers the `LanguageModel` API (also called the Prompt API), which lets extensions and web apps run AI inference without any cloud API calls.

Bot Booter uses Gemini Nano to classify Google Meet participants as bots or humans based on their name and first chat message. All classification happens locally on your machine -- no data leaves your browser.

---

## Step-by-Step Setup

### 1. Check Your Chrome Version

Gemini Nano requires **Chrome 146 or later**. Check your version at `chrome://version`.

If you are on an older version, update Chrome or install [Chrome Canary](https://www.google.com/chrome/canary/) or [Chrome Dev](https://www.google.com/chrome/dev/).

### 2. Enable Chrome Flags

Open `chrome://flags` in your address bar and set these two flags:

#### Flag 1: Optimization Guide On Device Model

- Search for: `#optimization-guide-on-device-model`
- Set to: **Enabled BypassPerfRequirement**

> **Why BypassPerfRequirement?** The default "Enabled" setting checks your hardware specs (RAM, CPU, disk space) and may reject machines that are perfectly capable of running the model. The bypass skips these checks.

#### Flag 2: Prompt API for Gemini Nano

- Search for: `#prompt-api-for-gemini-nano`
- Set to: **Enabled**

### 3. Relaunch Chrome

After setting both flags, click the **Relaunch** button at the bottom of the page. This fully restarts Chrome with the new flag configuration.

### 4. Download the Model

1. Open `chrome://components`
2. Find **"Optimization Guide On Device Model"**
3. Check the version number:
   - If it shows a version like `2025.x.x.x`, the model is already downloaded.
   - If it shows **0.0.0.0**, click **"Check for update"** and wait for it to download.
4. The model is approximately 1.5 GB. Download time depends on your connection speed.

### 5. Verify the API Is Available

Open DevTools (F12) on any Chrome tab and run in the Console:

```js
await LanguageModel.availability()
```

**Expected result:** `"available"`

You can also test a simple prompt:

```js
const session = await LanguageModel.create();
const result = await session.prompt('Is "Otter.ai Notetaker" a bot or a human? Reply yes or no.');
console.log(result);
session.destroy();
```

This should return something like `"Yes"` or `"Yes, Otter.ai Notetaker is a bot."`.

---

## Troubleshooting

### `LanguageModel.availability()` returns `"unavailable"`

**Possible causes:**

1. **Flags not set correctly.** Double-check both flags at `chrome://flags`. Make sure `#optimization-guide-on-device-model` is set to "Enabled BypassPerfRequirement" (not just "Enabled").

2. **Chrome not relaunched.** After changing flags you must relaunch Chrome. Use the Relaunch button or quit completely (Cmd+Q on macOS, not just closing windows).

3. **Model not yet downloaded.** Go to `chrome://components`, find "Optimization Guide On Device Model", and click "Check for update". Wait for the download to finish.

4. **Chrome version too old.** You need Chrome 146+. Check at `chrome://version`.

### `"The service is not running"` error

This typically means Chrome's optimization guide service failed to start.

1. **Quit Chrome completely** -- On macOS, press Cmd+Q (closing all windows is not enough; Chrome runs in the background). On Windows/Linux, make sure all Chrome processes are terminated.
2. **Reopen Chrome.**
3. **Go to `chrome://components`** and verify the model is downloaded.
4. **Wait 30-60 seconds** after opening Chrome before testing -- the service needs time to initialize.

### `chrome://components` shows "No components" or the list is empty

1. **Restart Chrome** completely (quit and reopen).
2. **Wait up to 5 minutes** -- the components page sometimes takes a moment to populate after a fresh launch.
3. If it still shows nothing, try navigating away and back to `chrome://components`.

### Content script cannot access `LanguageModel`

This is **by design**. The `LanguageModel` API is only available in:

- Extension service workers (background scripts)
- Extension pages (popups, options pages)
- Web page contexts (with origin trial or flags)

It is **not** available in content scripts, because content scripts run in an isolated world within the web page.

Bot Booter handles this correctly: `content.js` sends a `CLASSIFY_WITH_AI` message to `background.js`, which runs the classification in the service worker context and returns the result.

### Model downloaded but classification always returns "human"

1. Check the DevTools console for `[MeetBotDetector]` log messages. Look for lines like:
   ```
   [MeetBotDetector] AI classified "Otter.ai": BOT -- "yes..."
   ```
2. If you see `AI error: ...` messages, the model may be corrupted. Go to `chrome://components`, find the model, and click "Check for update" to re-download.

### Extension was reloaded and classification stopped working

If you reload the extension at `chrome://extensions`, the service worker restarts but the content script on existing Meet tabs still references the old extension context. You will see errors like:

```
Extension context invalidated
```

**Fix:** Reload the Google Meet tab after reloading the extension.

---

## How Bot Booter Uses Gemini Nano

The background service worker creates a short-lived `LanguageModel` session for each classification request:

1. A system prompt instructs the model to respond only with "yes" or "no" for bot classification.
2. The user prompt includes the participant's name and (optionally) their first chat message.
3. The model's response is checked: if it starts with "yes", the participant is flagged as a bot.
4. The session is immediately destroyed to free resources.

Each classification takes roughly 0.5-2 seconds depending on your hardware.
