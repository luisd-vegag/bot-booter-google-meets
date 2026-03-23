// 🥾 background.js — service worker for Bot Booter
// Handles AI classification via Gemini Nano (LanguageModel API)
// and extension icon badge updates.

chrome.runtime.onInstalled.addListener(() => {
  console.log('[MeetBotDetector] Extension installed');
});

async function classifyWithAI(name, firstMessage) {
  try {
    if (!('LanguageModel' in self)) return { isBot: false, error: 'LanguageModel not available' };
    const availability = await LanguageModel.availability();
    if (availability === 'unavailable') return { isBot: false, error: 'Model unavailable' };

    let session = null;
    try {
      session = await LanguageModel.create({
        expectedInputLanguages: ['en'],
        expectedOutputLanguages: ['en'],
        initialPrompts: [{
          role: 'system',
          content: `You classify Google Meet participants as bots or real humans.
Respond ONLY with "yes" (is a bot/AI note-taker) or "no" (is a human).

Bot examples: "Otter.ai", "Fireflies Notetaker", "Dev's Notetaker", "Meeting Recorder"
Human examples: "Luis Martinez", "Sarah K.", "John", "anonymous"`,
        }],
      });

      const prompt = firstMessage
        ? `Name: "${name}"\nFirst chat message: "${firstMessage.substring(0, 200)}"`
        : `Name: "${name}"`;

      const result = await session.prompt(`Is this a bot or AI note-taker?\n${prompt}`);
      const isBot = result.trim().toLowerCase().startsWith('yes');
      console.log(`[MeetBotDetector] AI classified "${name}": ${isBot ? 'BOT' : 'human'} — "${result.trim().substring(0, 100)}"`);
      return { isBot };
    } finally {
      if (session) session.destroy();
    }
  } catch (e) {
    console.warn('[MeetBotDetector] AI classification error:', e);
    return { isBot: false, error: e.message };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'UPDATE_BADGE') {
    const count = message.count;
    const text = count > 0 ? String(count) : '';
    chrome.action.setBadgeText({ text, tabId: sender.tab.id });
    chrome.action.setBadgeBackgroundColor({ color: '#c5221f', tabId: sender.tab.id });
    sendResponse({ ok: true });
    return false;
  }

  if (message.action === 'CLASSIFY_WITH_AI') {
    classifyWithAI(message.name, message.firstMessage).then(sendResponse);
    return true; // async response
  }

  return false;
});
