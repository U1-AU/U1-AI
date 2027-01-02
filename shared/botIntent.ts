export interface BotCreationIntent {
  isBotRequest: boolean;
  goal: string;
}

// Only a direct request to create something triggers a side effect, never a how-to question,
// quoted example, or a request to review a bot that already exists.
const BOT_INTENT_PATTERNS: RegExp[] = [
  /^(?:(?:please|hey)\s+|(?:can|could|would)\s+you\s+|(?:i\s+(?:want|need)\s+you\s+to)\s+)*(?:build|create|make|design|spin up|set up|generate)\s+(?:me\s+)?(?:(?:a|an|new|custom|autonomous|ai)\s+)*(?:bot|agent|assistant)\s+(?:to|that|for|which)\s+([\s\S]+)/i,
  /^(?:(?:please|hey)\s+|(?:can|could|would)\s+you\s+|(?:i\s+(?:want|need)\s+you\s+to)\s+)*(?:build|create|make|design|set up|generate)\s+(?:me\s+)?(?:a|an|new)\s+(.+?)\s+(?:bot|agent|assistant)\s*([\s\S]*)$/i,
  /^new\s+(?:bot|agent|assistant)\s*:\s*([\s\S]+)/i,
];

export function detectBotCreationIntent(prompt: string): BotCreationIntent {
  const clean = prompt.trim();
  if (!clean) return { isBotRequest: false, goal: '' };
  for (const re of BOT_INTENT_PATTERNS) {
    const m = clean.match(re);
    if (m?.[1] && m[1].trim().length >= 3) {
      return { isBotRequest: true, goal: [m[1], m[2]].filter(Boolean).join(' ').trim().replace(/[.!?]+$/, '') };
    }
  }
  return { isBotRequest: false, goal: '' };
}

