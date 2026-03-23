// ============================================================
// 🥾 Bot Booter — content.js
// Injects UI directly into Google Meet's chat and participant panels.
// No popup — everything lives inside the Meet page.
// ============================================================

const JOIN_CHAT_WINDOW_MS = 30_000;

const processedParticipants = new Set();
const confirmedBots = new Map(); // participantId → bot object
const removedBotNames = new Set(); // names of bots that were removed from the call
const pendingNewcomers = new Map();
const toastMessages = new Map(); // senderName → message text (captured from chat toasts)
let selfParticipantId = null; // cached self ID

// ============================================================
// HELPERS
// ============================================================

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function isSelfParticipant(participantId) {
  // Use cached self ID if known
  if (selfParticipantId) return participantId === selfParticipantId;

  // Check ALL elements with this participant ID (video tiles + list items)
  const els = document.querySelectorAll(`[data-participant-id="${participantId}"]`);
  for (const el of els) {
    if (el.querySelector('[data-self-name]') ||
        el.textContent?.includes('(You)') ||
        el.querySelector('.NnTWjc')?.textContent?.includes('You')) {
      selfParticipantId = participantId; // cache it
      console.log(`[MeetBotDetector] Self detected: ${participantId}`);
      return true;
    }
  }
  return false;
}

function detectSelf() {
  if (selfParticipantId) return;
  document.querySelectorAll('[data-participant-id]').forEach(el => {
    if (selfParticipantId) return;
    const pid = el.getAttribute('data-participant-id');

    // Method 1: "(You)" text (People panel list items)
    if (el.textContent?.includes('(You)')) {
      selfParticipantId = pid;
      console.log(`[MeetBotDetector] Self detected via (You): ${pid}`);
      return;
    }

    // Method 2: Self-only video tile controls — "Reframe" and "Backgrounds and effects"
    // only appear on your own tile
    if (el.querySelector('button[aria-label="Reframe"]') ||
        el.querySelector('button[aria-label*="Backgrounds"]')) {
      selfParticipantId = pid;
      console.log(`[MeetBotDetector] Self detected via tile controls: ${pid}`);
      return;
    }

    // Method 3: data-self-name attribute
    if (el.querySelector('[data-self-name]')) {
      selfParticipantId = pid;
      console.log(`[MeetBotDetector] Self detected via data-self-name: ${pid}`);
      return;
    }
  });
}

function getBotByName(name) {
  for (const bot of confirmedBots.values()) {
    if (bot.name === name) return bot;
  }
  return null;
}

function isBotName(name) {
  for (const bot of confirmedBots.values()) {
    if (bot.name === name) return true;
  }
  return false;
}

// ============================================================
// INJECTED STYLES
// ============================================================

function injectStyles() {
  if (document.getElementById('mbd-styles')) return;
  const style = document.createElement('style');
  style.id = 'mbd-styles';
  style.textContent = `
    /* Scan button */
    .mbd-btn {
      border: none;
      border-radius: 4px;
      font-family: inherit;
      font-size: 10px;
      font-weight: 500;
      cursor: pointer;
      padding: 3px 8px;
      white-space: nowrap;
    }
    .mbd-btn-scan {
      background: #1a73e8;
      color: #fff;
      padding: 4px 12px;
      font-size: 11px;
      border: none;
      border-radius: 12px;
      font-family: 'Google Sans', sans-serif;
      font-weight: 500;
      cursor: pointer;
    }
    .mbd-btn-scan:hover { background: #1765cc; }
    .mbd-btn-scan:disabled { opacity: 0.5; cursor: not-allowed; }
    .mbd-btn-remove-bots {
      background: #c5221f;
      color: #fff;
      border: none;
      border-radius: 12px;
      font-family: 'Google Sans', -apple-system, sans-serif;
      font-size: 11px;
      font-weight: 500;
      padding: 3px 10px;
      cursor: pointer;
      margin-left: 10px;
    }
    .mbd-btn-remove-bots:hover { background: #a50e0e; }
    .mbd-btn-remove-bots:disabled { opacity: 0.5; cursor: not-allowed; }

    /* Participant panel bot badge */
    .mbd-bot-badge {
      display: inline-block;
      background: #c5221f;
      color: #fff;
      font-size: 9px;
      font-weight: 700;
      padding: 1px 5px;
      border-radius: 8px;
      margin-left: 6px;
      vertical-align: middle;
      font-family: 'Google Sans', sans-serif;
      letter-spacing: 0.3px;
      cursor: pointer;
      transition: background 0.15s;
    }
    .mbd-bot-badge:hover {
      background: #a50e0e;
    }
    /* Only show ✕ on badges in the People panel list, not on video tiles */
    [role="listitem"] .mbd-bot-badge::after {
      content: ' ✕';
      font-size: 8px;
    }

    /* Bot messages — subtle dim */
    .mbd-bot-message {
      opacity: 0.6;
    }

    /* BOT label via CSS pseudo-element — can't be removed by Meet's re-rendering */
    .mbd-bot-sender::after {
      content: 'BOT';
      display: inline-block;
      background: #c5221f;
      color: #fff;
      font-size: 8px;
      font-weight: 700;
      padding: 1px 4px;
      border-radius: 3px;
      margin-left: 6px;
      vertical-align: middle;
      font-family: 'Google Sans', sans-serif;
      letter-spacing: 0.3px;
    }

    /* Red ring around bot avatar in chat */
    .mbd-bot-avatar {
      outline: 2px solid #c5221f !important;
      outline-offset: 1px;
      border-radius: 50%;
    }

    /* Strikethrough sender name for removed bots */
    .mbd-sender-removed {
      text-decoration: line-through;
      opacity: 0.5;
    }
    .mbd-sender-removed::after {
      content: 'BOT';
      text-decoration: none;
      display: inline-block;
      background: #c5221f;
      color: #fff;
      font-size: 8px;
      font-weight: 700;
      padding: 1px 4px;
      border-radius: 3px;
      margin-left: 6px;
      vertical-align: middle;
      font-family: 'Google Sans', sans-serif;
      letter-spacing: 0.3px;
    }

    /* Bot counter badge next to "In-call messages" header */
    .mbd-chat-badge {
      display: inline-block;
      background: #c5221f;
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 10px;
      margin-left: 8px;
      font-family: 'Google Sans', sans-serif;
      vertical-align: middle;
      cursor: pointer;
      transition: background 0.15s;
      border: none;
    }
    .mbd-chat-badge:hover {
      background: #a50e0e;
    }
  `;
  document.head.appendChild(style);
}

// ============================================================
// CHAT PANEL — bot counter badge + scan button on header
// ============================================================

function renderChatBanner() {
  // Find the chat panel heading — try multiple approaches
  const sidePanel = document.querySelector('[aria-label="Side panel"]');
  if (!sidePanel) return;

  // Try h2 first, then h1, then any heading-like element
  let heading = sidePanel.querySelector('h2') || sidePanel.querySelector('h1');

  // Fallback: find element containing "In-call messages" or chat panel title
  if (!heading) {
    sidePanel.querySelectorAll('div, span').forEach(el => {
      if (!heading && el.children.length === 0 &&
          (el.textContent?.includes('In-call messages') || el.textContent?.includes('messages'))) {
        heading = el;
      }
    });
  }
  if (!heading) return;

  const headerRow = heading.parentElement;
  let badge = document.getElementById('mbd-chat-badge');
  let scanBtn = document.getElementById('mbd-scan-btn');

  // Add scan button next to heading's close button if not present
  if (!scanBtn) {
    scanBtn = document.createElement('button');
    scanBtn.id = 'mbd-scan-btn';
    scanBtn.className = 'mbd-btn-scan';
    scanBtn.textContent = 'Scan';
    scanBtn.addEventListener('click', runManualScan);
    headerRow.appendChild(scanBtn);
  }

  if (confirmedBots.size === 0) {
    if (badge) badge.remove();
    return;
  }

  // Show/update bot count badge — clickable to remove all bots
  if (!badge) {
    badge = document.createElement('button');
    badge.id = 'mbd-chat-badge';
    badge.className = 'mbd-chat-badge';
    badge.title = 'Remove all bots';
    badge.addEventListener('click', async (e) => {
      e.stopPropagation();
      badge.disabled = true;
      badge.textContent = '...';
      const bots = Array.from(confirmedBots.values()).filter(b => b.participantId);
      for (const bot of bots) {
        const result = await removeParticipant(bot.participantId, bot.name);
        if (result.success) {
          removedBotNames.add(bot.name);
          confirmedBots.delete(bot.participantId);
        }
        await sleep(1500);
      }
      renderAll();
      updateIconBadge();
    });
    heading.appendChild(badge);
  }
  badge.textContent = `${confirmedBots.size} bot${confirmedBots.size > 1 ? 's' : ''} \uD83E\uDD7E`;
}

// ============================================================
// PARTICIPANT PANEL BADGES — "BOT" badge next to bot names
// ============================================================

function renderParticipantBadges() {
  // Method 1: Participants panel list items
  document.querySelectorAll('[role="listitem"][data-participant-id]').forEach((el) => {
    const participantId = el.getAttribute('data-participant-id');
    const existingBadge = el.querySelector('.mbd-bot-badge');

    if (participantId && confirmedBots.has(participantId)) {
      if (!existingBadge) {
        const badge = document.createElement('span');
        badge.className = 'mbd-bot-badge';
        badge.textContent = 'BOT';
        badge.title = 'Click to dismiss';
        badge.addEventListener('click', (e) => {
          e.stopPropagation();
          confirmedBots.delete(participantId);
          renderAll();
          updateIconBadge();
        });
        const nameEl = el.querySelector('.zWGUib') ||
          el.querySelector('span.notranslate') ||
          el.querySelector('span');
        if (nameEl) {
          nameEl.parentElement.insertBefore(badge, nameEl.nextSibling);
        }
      }
    } else if (existingBadge) {
      existingBadge.remove();
    }
  });

  // Method 2: Video tiles — add badge to name overlay
  document.querySelectorAll('[data-participant-id]').forEach((el) => {
    if (el.getAttribute('role') === 'listitem') return;
    const participantId = el.getAttribute('data-participant-id');
    const nameEl = el.querySelector('.zWGUib') ||
      el.querySelector('span.notranslate');
    if (!nameEl) return;
    const existingBadge = el.querySelector('.mbd-bot-badge');

    if (participantId && confirmedBots.has(participantId)) {
      if (!existingBadge) {
        const badge = document.createElement('span');
        badge.className = 'mbd-bot-badge';
        badge.textContent = 'BOT';
        badge.title = 'Click to dismiss';
        badge.addEventListener('click', (e) => {
          e.stopPropagation();
          confirmedBots.delete(participantId);
          renderAll();
          updateIconBadge();
        });
        nameEl.parentElement.insertBefore(badge, nameEl.nextSibling);
      }
    } else if (existingBadge) {
      existingBadge.remove();
    }
  });

  // Add "Remove Bots" button to People panel if bots exist
  renderRemoveBotsButton();
}

function renderRemoveBotsButton() {
  const existing = document.getElementById('mbd-remove-bots-btn');

  // Find the People panel — look for the container with "Mute all" / "Add people" buttons
  const peoplePanel = document.querySelector('[aria-label="Side panel"]') ||
    document.querySelector('[aria-label="Left side panel"]');
  if (!peoplePanel) {
    if (existing) existing.remove();
    return;
  }

  // Only show if the People panel has participant list items visible
  const listItems = peoplePanel.querySelectorAll('[role="listitem"][data-participant-id]');
  if (listItems.length === 0) {
    if (existing) existing.remove();
    return;
  }

  // Count bots in the current participants panel
  let botCount = 0;
  listItems.forEach(el => {
    const pid = el.getAttribute('data-participant-id');
    if (pid && confirmedBots.has(pid)) botCount++;
  });

  if (botCount === 0) {
    if (existing) existing.remove();
    return;
  }

  // Find the "Contributors" header row to inject the button next to it
  // Look for a button/element that contains "Contributors" text
  let contributorsHeader = null;
  peoplePanel.querySelectorAll('button, [role="button"], div').forEach(el => {
    if (el.textContent?.trim().startsWith('Contributors') && !el.closest('#mbd-remove-bots-btn')) {
      contributorsHeader = el;
    }
  });

  if (!contributorsHeader) return;

  if (!existing) {
    const btn = document.createElement('button');
    btn.id = 'mbd-remove-bots-btn';
    btn.className = 'mbd-btn-remove-bots';
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      btn.disabled = true;
      btn.textContent = '...';
      const bots = Array.from(confirmedBots.values()).filter(b => b.participantId);
      for (const bot of bots) {
        const result = await removeParticipant(bot.participantId, bot.name);
        if (result.success) {
          removedBotNames.add(bot.name);
          confirmedBots.delete(bot.participantId);
        }
        await sleep(1500);
      }
      renderAll();
      updateIconBadge();
    });
    contributorsHeader.appendChild(btn);
  }

  const btn = document.getElementById('mbd-remove-bots-btn');
  if (btn && !btn.disabled) {
    btn.textContent = `Remove ${botCount} bot${botCount > 1 ? 's' : ''}`;
  }
}

// ============================================================
// HIGHLIGHT BOT MESSAGES IN CHAT
// ============================================================

function highlightBotMessages() {
  const TIME_RE = /^\d{1,2}:\d{2}\s*(AM|PM)?$/i;
  document.querySelectorAll('.aops0b').forEach((group) => {
    const header = group.querySelector('.HNucUd');
    if (!header) return;

    let senderEl = null;
    let senderText = null;
    for (const child of header.children) {
      const text = child.textContent?.trim();
      if (text && !TIME_RE.test(text)) {
        senderEl = child;
        senderText = text;
        break;
      }
    }
    if (!senderText) return;

    const isBot = isBotName(senderText);
    const isRemoved = removedBotNames.has(senderText);
    const isFlagged = isBot || isRemoved;

    // Dim messages (only change if needed to avoid triggering observer)
    group.querySelectorAll('[data-message-id]').forEach((msg) => {
      if (msg.classList.contains('mbd-bot-message') !== isFlagged) {
        msg.classList.toggle('mbd-bot-message', isFlagged);
      }
    });

    // Toggle CSS classes only — no DOM elements added (prevents blink from Meet re-renders)
    if (senderEl) {
      if (!senderEl.classList.contains('mbd-bot-sender') && isFlagged && !isRemoved) {
        senderEl.classList.add('mbd-bot-sender');
      } else if (senderEl.classList.contains('mbd-bot-sender') && (!isFlagged || isRemoved)) {
        senderEl.classList.remove('mbd-bot-sender');
      }
      if (!senderEl.classList.contains('mbd-sender-removed') && isRemoved) {
        senderEl.classList.add('mbd-sender-removed');
      } else if (senderEl.classList.contains('mbd-sender-removed') && !isRemoved) {
        senderEl.classList.remove('mbd-sender-removed');
      }
    }

    // Red ring on avatar
    const avatarContainer = group.closest('.eWHPEf') || group.closest('.eTSJmf');
    if (avatarContainer) {
      const avatar = avatarContainer.querySelector('img');
      if (avatar) {
        if (!avatar.classList.contains('mbd-bot-avatar') && isFlagged) {
          avatar.classList.add('mbd-bot-avatar');
        } else if (avatar.classList.contains('mbd-bot-avatar') && !isFlagged) {
          avatar.classList.remove('mbd-bot-avatar');
        }
      }
    }
  });
}

// ============================================================
// ICON BADGE — shows bot count on extension icon
// ============================================================

function updateIconBadge() {
  try {
    chrome.runtime.sendMessage({
      action: 'UPDATE_BADGE',
      count: confirmedBots.size,
    }).catch(() => {});
  } catch (e) {
    // Extension context invalidated after reload — harmless
  }
}

// ============================================================
// AI CLASSIFICATION — delegates to background service worker
// (LanguageModel API not available in content script context)
// ============================================================

async function classifyWithAI(name, firstMessage = null) {
  try {
    if (!chrome?.runtime?.sendMessage) {
      console.error('[MeetBotDetector] Extension context invalidated — please refresh the page');
      return false;
    }
    const response = await chrome.runtime.sendMessage({
      action: 'CLASSIFY_WITH_AI',
      name,
      firstMessage,
    });
    if (response?.error) {
      console.warn(`[MeetBotDetector] AI error: ${response.error}`);
    }
    return response?.isBot || false;
  } catch (e) {
    if (e.message?.includes('Extension context') || e.message?.includes('sendMessage')) {
      console.error('[MeetBotDetector] Extension was reloaded — please refresh the Meet page');
    } else {
      console.warn('[MeetBotDetector] AI classification error:', e);
    }
    return false;
  }
}

// ============================================================
// PARTICIPANT DOM HELPERS
// ============================================================

function getParticipants() {
  const participants = [];
  const seen = new Set();

  document.querySelectorAll('[role="listitem"][data-participant-id]').forEach((el) => {
    const name = el.getAttribute('aria-label')?.trim();
    const participantId = el.getAttribute('data-participant-id');
    if (name && participantId && !seen.has(participantId)) {
      seen.add(participantId);
      participants.push({ name, participantId });
    }
  });

  if (participants.length === 0) {
    document.querySelectorAll('[data-participant-id]').forEach((el) => {
      const nameEl =
        el.querySelector('[data-self-name]') ||
        el.querySelector('.zWGUib') ||
        el.querySelector('span.notranslate') ||
        el.querySelector('span[dir="auto"]');
      const name = nameEl?.textContent?.trim() || el.getAttribute('aria-label')?.trim();
      const participantId = el.getAttribute('data-participant-id');
      if (name && participantId && !seen.has(participantId)) {
        seen.add(participantId);
        participants.push({ name, participantId });
      }
    });
  }

  return participants;
}

// ============================================================
// CHAT HELPER — finds the latest message from ONE specific sender
// ============================================================

function getLatestMessageFromSender(senderName) {
  const TIME_RE = /^\d{1,2}:\d{2}\s*(AM|PM)?$/i;
  const groups = document.querySelectorAll('.aops0b');
  let latestMessage = null;

  groups.forEach((group) => {
    const header = group.querySelector('.HNucUd');
    if (!header) return;

    let senderText = null;
    for (const child of header.children) {
      const text = child.textContent?.trim();
      if (text && !TIME_RE.test(text)) {
        senderText = text;
        break;
      }
    }
    if (!senderText) return;

    const senderLower = senderText.toLowerCase();
    const targetLower = senderName.toLowerCase();
    if (!senderLower.includes(targetLower) && !targetLower.includes(senderLower)) return;

    group.querySelectorAll('[data-message-id]').forEach((el) => {
      const body =
        el.querySelector('[jsname="dTKtvb"]')?.textContent?.trim() ||
        el.querySelector('.ptNLrf')?.textContent?.trim();
      if (body) latestMessage = body;
    });
  });

  // Fallback: check toast-captured messages (works when chat panel is closed)
  if (!latestMessage) {
    for (const [name, msg] of toastMessages) {
      const nameLower = name.toLowerCase();
      const targetLower = senderName.toLowerCase();
      if (nameLower.includes(targetLower) || targetLower.includes(nameLower)) {
        latestMessage = msg;
      }
    }
  }

  return latestMessage;
}

// ============================================================
// CORE: Handle a new participant joining
// ============================================================

async function handleNewParticipant(participant) {
  const { name, participantId } = participant;
  const key = participantId || name;

  if (processedParticipants.has(key)) return;
  processedParticipants.add(key);

  console.log(`[MeetBotDetector] New joiner: "${name}"`);

  // Wait up to 30s for a chat message, then classify with AI
  const joinedAt = Date.now();
  pendingNewcomers.set(key, { name, participantId, joinedAt });

  const intervalId = setInterval(async () => {
    const elapsed = Date.now() - joinedAt;
    const firstMessage = getLatestMessageFromSender(name);

    if (firstMessage) {
      clearInterval(intervalId);
      pendingNewcomers.delete(key);

      // Check self AFTER async wait — by now detectSelf has likely run
      detectSelf();
      if (isSelfParticipant(participantId)) return;

      console.log(`[MeetBotDetector] "${name}" sent a message at +${Math.round(elapsed / 1000)}s`);
      const isBot = await classifyWithAI(name, firstMessage);
      if (isBot && !isSelfParticipant(participantId)) flagAsBot(name, participantId, 'ai', firstMessage);

    } else if (elapsed >= JOIN_CHAT_WINDOW_MS) {
      clearInterval(intervalId);
      pendingNewcomers.delete(key);

      // Check self AFTER async wait
      detectSelf();
      if (isSelfParticipant(participantId)) return;

      console.log(`[MeetBotDetector] "${name}" sent no message in 30s — AI name check`);
      const isBot = await classifyWithAI(name, null);
      if (isBot && !isSelfParticipant(participantId)) flagAsBot(name, participantId, 'ai', null);
    }
  }, 3000);
}

// ============================================================
// MANUAL SCAN — triggered by Scan button in banner
// ============================================================

async function runManualScan() {
  const scanBtn = document.querySelector('.mbd-btn-scan');
  if (scanBtn) {
    scanBtn.disabled = true;
    scanBtn.textContent = 'Scanning...';
  }

  // Get participants, skipping self
  detectSelf();
  const allParticipants = getParticipants();
  const participants = [];
  for (const p of allParticipants) {
    const selfFound = isSelfParticipant(p.participantId);
    console.log(`[MeetBotDetector] Participant: "${p.name}" id=${p.participantId} self=${selfFound}`);
    if (!selfFound) participants.push(p);
  }
  console.log(`[MeetBotDetector] Manual scan: ${participants.length} to scan (${allParticipants.length} total, ${allParticipants.length - participants.length} skipped as self)`);

  // Track names we've already flagged via chat message to avoid flagging
  // a different participant with the same name for the same message
  const flaggedNames = new Set();

  for (const p of participants) {
    const key = p.participantId || p.name;
    if (confirmedBots.has(key)) continue; // already flagged

    const firstMessage = getLatestMessageFromSender(p.name);

    // If another participant with the same name was already flagged via this message, skip
    if (firstMessage && flaggedNames.has(p.name)) {
      console.log(`[MeetBotDetector] Skipping "${p.name}" [${p.participantId}] — same-name participant already flagged`);
      continue;
    }

    console.log(`[MeetBotDetector] Scanning "${p.name}" [${p.participantId}]${firstMessage ? ` (message: "${firstMessage.substring(0, 50)}")` : ''}`);

    const isBot = await classifyWithAI(p.name, firstMessage);
    if (isBot) {
      flagAsBot(p.name, p.participantId, 'ai', firstMessage);
      flaggedNames.add(p.name);
    }
  }

  if (scanBtn) {
    scanBtn.disabled = false;
    scanBtn.textContent = 'Scan';
  }

  renderAll();
}

// ============================================================
// FLAG A BOT — updates all UI surfaces
// ============================================================

function flagAsBot(name, participantId, detectedBy, evidence) {
  const key = participantId || name;
  if (confirmedBots.has(key)) return;

  const bot = {
    name,
    participantId,
    detectedBy,
    evidence: evidence
      ? evidence.substring(0, 120) + (evidence.length > 120 ? '\u2026' : '')
      : null,
    flaggedAt: Date.now(),
  };

  confirmedBots.set(key, bot);
  console.log(`[MeetBotDetector] Bot confirmed: "${name}" via ${detectedBy}`);

  renderAll();
  updateIconBadge();
}

// ============================================================
// CHAT TOAST WATCHER — captures messages from notification toasts
// when the chat panel is closed
// ============================================================

function watchChatToasts() {
  // Meet shows a toast notification at the bottom when a chat message arrives
  // and the chat panel is closed. DOM structure (confirmed via live debug):
  //   div.JXChuc          ← toast container
  //     div.ugFUlc        ← content wrapper
  //       div.okf28       ← sender name container
  //         span.jxbsue   ← sender name text
  //       div.huGk4e      ← message text

  document.querySelectorAll('.JXChuc, .ugFUlc').forEach(toast => {
    const senderEl = toast.querySelector('.jxbsue') || toast.querySelector('.okf28');
    const messageEl = toast.querySelector('.huGk4e');

    if (!senderEl || !messageEl) return;

    const sender = senderEl.textContent?.trim();
    const message = messageEl.textContent?.trim();

    if (!sender || !message || toastMessages.has(sender)) return;

    console.log(`[MeetBotDetector] Toast captured: "${sender}" → "${message.substring(0, 80)}"`);
    toastMessages.set(sender, message);

    // If this sender was already processed (30s window expired with no message),
    // re-evaluate them now with the newly captured message
    reclassifyWithNewMessage(sender, message);
  });
}

async function reclassifyWithNewMessage(senderName, message) {
  // Find the participant who was already processed but not flagged
  const participants = getParticipants();
  for (const p of participants) {
    const key = p.participantId || p.name;
    if (confirmedBots.has(key)) continue; // already flagged
    if (isSelfParticipant(p.participantId)) continue;

    // Fuzzy match name
    const pLower = p.name.toLowerCase();
    const sLower = senderName.toLowerCase();
    if (!pLower.includes(sLower) && !sLower.includes(pLower)) continue;

    // Only reclassify if they were already processed (past the 30s window)
    if (pendingNewcomers.has(key)) continue; // still in polling window

    console.log(`[MeetBotDetector] Reclassifying "${p.name}" with late message: "${message.substring(0, 50)}"`);
    const isBot = await classifyWithAI(p.name, message);
    if (isBot) flagAsBot(p.name, p.participantId, 'ai', message);
  }
}

// ============================================================
// PARTICIPANT OBSERVER — watches for new joiners + re-renders UI
// ============================================================

let participantObserver = null;

function renderAll() {
  renderChatBanner();
  renderParticipantBadges();
  highlightBotMessages();
}

function startWatchingParticipants() {
  if (participantObserver) return;

  getParticipants().forEach((p) => {
    processedParticipants.add(p.participantId || p.name);
  });

  console.log('[MeetBotDetector] Watching for new joiners...');

  // Observer only checks for new participants — no UI rendering here
  let debounceTimer = null;
  participantObserver = new MutationObserver(() => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      detectSelf();
      const current = getParticipants();
      for (const p of current) {
        const key = p.participantId || p.name;
        if (!processedParticipants.has(key)) {
          handleNewParticipant(p);
        }
      }
    }, 500);
  });

  // Toast watching — fast interval to catch messages quickly
  setInterval(watchChatToasts, 1000);

  // UI rendering — slower interval to avoid performance issues
  setInterval(() => {
    renderChatBanner();
    renderParticipantBadges();
    highlightBotMessages();
  }, 2000);

  participantObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

// ============================================================
// REMOVE PARTICIPANT (host only)
// ============================================================

async function removeParticipant(participantId, name) {
  try {
    console.log(`[MeetBotDetector] Remove: looking for "${name}" (${participantId})`);

    // Dismiss any existing dialog first (leftover from previous removal)
    await dismissExistingDialog();

    const els = document.querySelectorAll(`[data-participant-id="${participantId}"]`);
    console.log(`[MeetBotDetector] Remove: found ${els.length} elements`);
    if (els.length === 0) return { success: false, reason: 'Participant not found' };

    const tile = els[0];
    tile.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    tile.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    await sleep(500);

    let moreBtn = null;
    for (const el of els) {
      moreBtn = el.querySelector('button[aria-label*="More options for"]') ||
                el.querySelector('button[aria-label*="More actions"]');
      if (moreBtn) break;
    }
    if (!moreBtn) {
      moreBtn = document.querySelector(`button[aria-label*="More options for ${name}"]`);
    }
    if (!moreBtn) return { success: false, reason: '"More options" button not found' };

    console.log(`[MeetBotDetector] Remove: clicking more options`);
    moreBtn.click();
    await sleep(700);

    const removeBtn = findRemoveButton();
    if (!removeBtn) return { success: false, reason: 'Remove not found — are you the host?' };

    console.log(`[MeetBotDetector] Remove: clicking remove in menu`);
    removeBtn.click();

    // Wait for confirmation dialog to appear (poll for up to 3 seconds)
    let confirmBtn = null;
    for (let i = 0; i < 6; i++) {
      await sleep(500);
      confirmBtn = findConfirmButton();
      if (confirmBtn) break;
    }

    if (confirmBtn) {
      console.log(`[MeetBotDetector] Remove: clicking confirm`);
      confirmBtn.click();
      await sleep(1500); // wait for dialog to close and participant to be removed
    } else {
      console.log(`[MeetBotDetector] Remove: no confirm dialog found, assuming direct removal`);
      await sleep(500);
    }

    return { success: true };
  } catch (e) {
    console.error('[MeetBotDetector] Remove error:', e);
    return { success: false, reason: e.message };
  }
}

async function dismissExistingDialog() {
  // If there's a leftover confirmation dialog from a previous removal, close it
  const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
  for (const dialog of dialogs) {
    const closeBtn = Array.from(dialog.querySelectorAll('button')).find(b =>
      b.textContent?.toLowerCase().includes('close') ||
      b.textContent?.toLowerCase().includes('cancel')
    );
    if (closeBtn) {
      console.log('[MeetBotDetector] Remove: dismissing leftover dialog');
      closeBtn.click();
      await sleep(500);
      return;
    }
  }
  // Also try pressing Escape to close any open menu/dialog
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await sleep(300);
}

function findRemoveButton() {
  const candidates = [
    ...document.querySelectorAll('[aria-label*="Remove"]'),
    ...document.querySelectorAll('[data-tooltip*="Remove"]'),
    ...document.querySelectorAll('li[role="menuitem"]'),
  ];
  for (const el of candidates) {
    const text = el.textContent?.toLowerCase() || '';
    const label = el.getAttribute('aria-label')?.toLowerCase() || '';
    if (text.includes('remove') || label.includes('remove')) return el;
  }
  return null;
}

function findConfirmButton() {
  // Look for the confirmation dialog — it contains "from the call?" text
  const allElements = document.querySelectorAll('[role="dialog"], [role="alertdialog"], [class*="dialog"], [class*="Dialog"]');

  // Also find by content — look for elements containing "from the call?"
  let dialogEl = null;
  for (const el of allElements) {
    if (el.textContent?.includes('from the call')) {
      dialogEl = el;
      break;
    }
  }

  // If we found the dialog, look for Remove button inside it
  if (dialogEl) {
    for (const el of dialogEl.querySelectorAll('button, [role="button"], span[role="button"], [jsname]')) {
      const text = el.textContent?.trim();
      if (text === 'Remove') {
        console.log('[MeetBotDetector] Found confirm button in dialog');
        return el;
      }
    }
  }

  // Broader search: find any clickable element with exactly "Remove" text
  // but NOT our injected buttons (which have class mbd-)
  for (const el of document.querySelectorAll('button, [role="button"]')) {
    if (el.classList.contains('mbd-btn-remove-bots') || el.id === 'mbd-remove-bots-btn') continue;
    if (el.closest('#mbd-chat-badge')) continue;
    const text = el.textContent?.trim();
    if (text === 'Remove') {
      console.log('[MeetBotDetector] Found confirm button via broad search');
      return el;
    }
  }

  console.log('[MeetBotDetector] Confirm button NOT found');
  return null;
}

// ============================================================
// AUTO-START
// ============================================================

function waitForMeetReady() {
  const check = setInterval(() => {
    const ready =
      document.querySelector('[data-participant-id]') ||
      document.querySelector('[jsname="HlFzId"]');

    if (ready) {
      clearInterval(check);
      injectStyles();
      detectSelf();
      startWatchingParticipants();
      updateIconBadge();
    }
  }, 1000);

  setTimeout(() => clearInterval(check), 120_000);
}

waitForMeetReady();
console.log('[MeetBotDetector] Content script loaded — waiting for Meet to be ready');
