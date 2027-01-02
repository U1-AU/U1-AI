export interface BotCreationIntent {
  isBotRequest: boolean;
  goal: string;
}

// Recognise direct bot-building and ongoing-work requests for a proposal only.
// Detection never grants permission to create or run a bot.
const BOT_INTENT_PATTERNS: RegExp[] = [
  /^(?:(?:please|hey)\s+|(?:can|could|would)\s+you\s+|(?:i\s+(?:want|need)\s+you\s+to)\s+)*(?:build|create|make|design|spin up|set up|generate)\s+(?:me\s+)?(?:(?:a|an|new|custom|autonomous|ai)\s+)*(?:bot|agent|assistant)\s+(?:to|that|for|which)\s+([\s\S]+)/i,
  /^(?:(?:please|hey)\s+|(?:can|could|would)\s+you\s+|(?:i\s+(?:want|need)\s+you\s+to)\s+)*(?:build|create|make|design|set up|generate)\s+(?:me\s+)?(?:a|an|new)\s+(.+?)\s+(?:bot|agent|assistant)\s*([\s\S]*)$/i,
  /^new\s+(?:bot|agent|assistant)\s*:\s*([\s\S]+)/i,
  /^(?:(?:please|hey)\s+|(?:can|could|would)\s+you\s+|(?:i\s+(?:want|need)\s+you\s+to)\s+)*(?=.{3,2500}$)((?:(?:autonomously\s+)?(?:trade|trading)\b[^.!?]*(?:autonomously|automatically|on my behalf|for me|without me)|(?:autonomously|automatically)\s+trade\b[^.!?]*|(?:monitor|track|watch|research|check|keep an eye on)\b[^.!?]*(?:every\s+(?:day|week|hour|morning|night)|daily|weekly|hourly|continuously|ongoing|automatically|and (?:alert|notify|report) me))[^.!?]*)[.!?]*$/i,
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

