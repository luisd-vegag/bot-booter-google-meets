# 🥾 Architecture

Technical architecture document for Bot Booter.

---

## Component Overview

### `manifest.json`

Manifest V3 extension configuration. Key points:

- **Permissions:** `activeTab`, `scripting`, `storage`
- **Host permissions:** `https://meet.google.com/*`
- **Content script:** `content.js` injected at `document_idle` on all Meet pages
- **Service worker:** `background.js` handles AI classification and badge updates
- **No popup:** The `action` field has only icons, no `default_popup`. All UI is injected in-page.

### `content.js`

The main script, injected into every Google Meet page. Responsibilities:

- Inject CSS styles for bot badges, labels, and dimming
- Watch for new participants via MutationObserver on `document.body`
- Detect the local user (self) to avoid false positives
- Poll for chat messages during the 30-second newcomer window
- Watch for toast notifications (chat messages when panel is closed)
- Render UI elements: chat header badge, scan button, participant badges, remove button
- Orchestrate the bot removal flow (simulated clicks)
- Communicate with the background service worker for AI classification

### `background.js`

Lightweight service worker. Responsibilities:

- Run Gemini Nano `LanguageModel` API (not available in content script context)
- Handle `CLASSIFY_WITH_AI` messages from content script
- Handle `UPDATE_BADGE` messages to set the extension icon badge count

---

## Detection Pipeline

### Phase 1: Participant Discovery

```
MutationObserver fires (any DOM change in document.body)
  --> Debounce 500ms
  --> getParticipants() extracts current participant list
  --> Compare against processedParticipants Set
  --> New participants enter handleNewParticipant()
```

Participants are extracted from DOM elements matching `[role="listitem"][data-participant-id]`. The `aria-label` attribute provides the participant name, and `data-participant-id` provides a stable unique ID.

### Phase 2: Self-Detection

Before processing any participant, the extension determines who the local user is. Three detection methods, in order of reliability:

1. **"(You)" text** -- In the People panel, the local user's list item contains "(You)" in its text content.
2. **Tile controls** -- The local user's video tile has "Reframe" and "Backgrounds and effects" buttons that other tiles lack.
3. **`data-self-name` attribute** -- Some Meet DOM states include this attribute on the local user's element.

The self participant ID is cached after first detection to avoid repeated DOM queries.

### Phase 3: Message Monitoring (30-second window)

For each new participant:

1. A 30-second polling loop starts (polling every 3 seconds).
2. Each tick calls `getLatestMessageFromSender(name)` to check if the participant has sent a chat message.
3. **If a message is found:** Send both the name and message to Gemini Nano for classification.
4. **If 30 seconds elapse with no message:** Send only the name to Gemini Nano.

### Phase 4: Toast Notification Capture

When the chat panel is closed, Meet shows toast notifications at the bottom of the screen for incoming messages. The extension watches for these via a 1-second interval:

```
Toast DOM structure:
  div.JXChuc          <-- toast container
    div.ugFUlc        <-- content wrapper
      div.okf28       <-- sender name container
        span.jxbsue   <-- sender name text
      div.huGk4e      <-- message text
```

Captured toast messages are stored in the `toastMessages` Map and are used as fallback evidence when `getLatestMessageFromSender()` finds no messages in the chat panel DOM.

### Phase 5: AI Classification

The content script sends a message to the background service worker:

```js
chrome.runtime.sendMessage({
  action: 'CLASSIFY_WITH_AI',
  name: 'Otter.ai Notetaker',
  firstMessage: 'Hi, I am an AI assistant...'
})
```

The service worker:

1. Checks `LanguageModel` availability
2. Creates a session with a system prompt defining bot vs. human examples
3. Sends the participant name (and optionally their message) as a user prompt
4. Parses the response: if it starts with "yes", the participant is a bot
5. Destroys the session and returns `{ isBot: true/false }`

### Phase 6: Reclassification

If a participant was already processed (30-second window expired) but a toast message arrives later, `reclassifyWithNewMessage()` re-runs AI classification with the new evidence. This catches bots that send their first message after the initial monitoring window.

---

## Self-Detection Mechanism

Self-detection prevents the extension from flagging the local user as a bot. The `detectSelf()` function runs:

- On initial startup
- Before each MutationObserver processing cycle
- Before manual scans

It examines all `[data-participant-id]` elements for these signals:

| Signal | Location | Reliability |
|--------|----------|-------------|
| `(You)` in text content | People panel list items | High |
| `button[aria-label="Reframe"]` | Own video tile only | High |
| `button[aria-label*="Backgrounds"]` | Own video tile only | High |
| `[data-self-name]` attribute | Various | Medium |

Once detected, the participant ID is cached in `selfParticipantId` and all subsequent checks are instant.

---

## UI Injection Strategy

The extension injects UI into four surfaces within the Meet page. Each surface uses a different rendering approach based on Meet's re-rendering behavior.

### Chat Panel: Bot Labels on Messages

**Problem:** Meet aggressively re-renders chat message DOM elements. Adding child elements causes visual "blinks" as Meet removes and re-adds them.

**Solution:** Use CSS `::after` pseudo-elements via class toggles instead of injecting DOM nodes.

```css
.mbd-bot-sender::after {
  content: 'BOT';
  /* red badge styling */
}
```

The `highlightBotMessages()` function toggles CSS classes on sender name elements:
- `.mbd-bot-sender` -- Adds a red "BOT" badge via `::after`
- `.mbd-sender-removed` -- Adds strikethrough + "BOT" badge for removed bots
- `.mbd-bot-message` -- Dims message text (opacity: 0.6)
- `.mbd-bot-avatar` -- Red outline ring on the sender's avatar image

### Chat Header: Bot Count Badge + Scan Button

Injected into the chat panel's header row (next to the "In-call messages" heading):

- **Bot count badge** (`#mbd-chat-badge`) -- Shows "N bots" with a boot emoji. Clickable to remove all bots.
- **Scan button** (`#mbd-scan-btn`) -- Triggers a manual scan of all participants.

These are actual DOM elements (buttons), not pseudo-elements, because the header is stable and not re-rendered by Meet.

### Participants Panel: BOT Badges

Injected next to participant names in both:
- **People panel list items** (`[role="listitem"][data-participant-id]`)
- **Video tiles** (`[data-participant-id]` without `role="listitem"`)

Each badge is a `<span class="mbd-bot-badge">BOT</span>` inserted after the name element. In the People panel, badges show a click-to-dismiss "x" via CSS `::after` on `[role="listitem"] .mbd-bot-badge`.

### Contributors Header: Remove Bots Button

A red "Remove N bots" button (`#mbd-remove-bots-btn`) injected into the "Contributors" section header of the People panel. Clicking it iterates through all confirmed bots and runs the removal flow for each.

---

## Chat DOM Structure

The chat panel uses this DOM hierarchy (class names confirmed via live debugging):

```
div.aops0b                        <-- message group (one per sender per time block)
  div.HNucUd                      <-- header row
    [child 1: sender name]        <-- NOT a fixed class; extracted by skipping timestamp
    [child 2: timestamp]          <-- matches /^\d{1,2}:\d{2}\s*(AM|PM)?$/i
  div.beTDc                       <-- message container
    div.RLrADb[data-message-id]   <-- individual message
      div.ptNLrf
        [jsname="dTKtvb"]         <-- message text body
```

**Sender name extraction** is class-agnostic: the code iterates over children of `.HNucUd` and picks the first child whose text does NOT match the time regex. This is more resilient to class name changes than targeting a specific class.

---

## Why Observer and Rendering Are Decoupled

The MutationObserver and the UI rendering run on separate timers:

- **MutationObserver callback** -- Only checks for new participants (debounced 500ms). Does NOT render UI.
- **Rendering interval** -- Runs every 2 seconds. Calls `renderChatBanner()`, `renderParticipantBadges()`, and `highlightBotMessages()`.
- **Toast watcher** -- Runs every 1 second. Captures toast messages quickly before they disappear.

**Why separate?** The MutationObserver fires on every DOM change in `document.body` (which is extremely frequent in Meet). If rendering happened inside the observer callback, it would cause:

1. **Performance issues** -- Rendering on every mutation would be wasteful.
2. **Infinite loops** -- Rendering changes the DOM, which triggers the observer, which renders again.
3. **Visual blinks** -- Rapid add/remove cycles create flickering.

The 2-second rendering interval is a deliberate tradeoff: bot badges may take up to 2 seconds to appear, but the UI remains stable and performant.

---

## Removal Flow

Bot removal simulates the manual UI flow that a meeting host would perform:

```
1. Dismiss any leftover dialog (Escape key + close button search)
2. Find the participant's DOM element via [data-participant-id]
3. Dispatch mouseenter/mouseover events to trigger hover state
4. Wait 500ms for hover UI to appear
5. Click "More options for [name]" button (aria-label match)
6. Wait 700ms for context menu to appear
7. Find and click "Remove" menu item
8. Wait up to 3 seconds for confirmation dialog
9. Click "Remove" in the confirmation dialog
10. Wait 1.5 seconds for the removal to complete
```

The flow includes safeguards:

- **Dialog dismissal** before each removal to handle leftover dialogs
- **Multiple selector strategies** for each button (aria-label, data-tooltip, text content)
- **Exclusion of extension's own buttons** when searching for "Remove" (to avoid clicking the "Remove N bots" button instead of Meet's confirmation)

Between batch removals, a 1.5-second delay prevents overwhelming Meet's UI.

---

## Key Design Decisions

### AI-Only Classification (No Regex)

Previous versions used regex patterns (`KNOWN_BOT_NAME_PATTERNS`) as a first pass. The current version removed all regex and relies entirely on Gemini Nano. Rationale:

- New bot services appear frequently; regex lists become stale
- Gemini Nano understands naming conventions contextually (e.g., "[Name]'s Notetaker")
- Eliminates a category of false positives from overly broad patterns
- Simpler code with a single classification path

### No Popup Window

The original version used a Chrome extension popup (`popup.html`) for bot management. The current version moved everything in-page. Rationale:

- The popup closes when you click away, making it awkward during a call
- In-page UI is visible alongside the participant list
- Bot badges on video tiles provide instant visual feedback
- The "Remove N bots" button is directly in the People panel where you expect controls

### CSS Pseudo-Elements for Chat Labels

Using `::after` pseudo-elements instead of injected `<span>` elements for chat bot labels. Rationale:

- Meet's chat panel frequently re-renders message groups
- Injected DOM nodes get removed during re-renders, causing visible blinks
- CSS classes survive re-renders because Meet preserves the element (just updates children)
- The `::after` approach is invisible to Meet's DOM diffing

### 30-Second Message Window

The 30-second polling window before classifying name-only is a balance between:

- **Speed** -- Users want fast detection
- **Accuracy** -- A chat message provides much stronger signal than a name alone
- **Bot behavior** -- Most note-taker bots send their introductory message within 10-20 seconds of joining

---

## Chrome Extension Message Protocol

| Message | Direction | Payload | Response |
|---------|-----------|---------|----------|
| `CLASSIFY_WITH_AI` | content --> background | `{ name, firstMessage }` | `{ isBot, error? }` |
| `UPDATE_BADGE` | content --> background | `{ count }` | `{ ok: true }` |

The content script uses `chrome.runtime.sendMessage()` and the background script listens via `chrome.runtime.onMessage`. The `CLASSIFY_WITH_AI` handler returns `true` from the listener to indicate an async response via `sendResponse()`.
