import type { ProviderMessage } from './providers.js';
import { redactSensitiveText } from './trustCenter.js';

/**
 * Secret filter for models that run online (U1-0121, U1-0135).
 * Before a conversation leaves this computer for a cloud model, high-confidence secrets (API keys,
 * tokens, private keys, card numbers, passwords in connection strings, webhook URLs) are replaced with
 * a tag such as [REDACTED:API_KEY]. Models on this computer still see the text as written.
 */
export interface CloudRedaction {
  messages: ProviderMessage[];
  redacted: number;
}

function redactHigh(text: string): { text: string; count: number } {
  const { findings } = redactSensitiveText(text);
  const high = findings.filter((finding) => finding.confidence === 'high');
  if (!high.length) return { text, count: 0 };
  let out = '';
  let cursor = 0;
  for (const finding of high) {
    out += text.slice(cursor, finding.start) + `[REDACTED:${finding.kind.toUpperCase()}]`;
    cursor = finding.end;
  }
  return { text: out + text.slice(cursor), count: high.length };
}

function redactValue(value: unknown, counter: { n: number }): unknown {
  if (typeof value === 'string') {
    const { text, count } = redactHigh(value);
    counter.n += count;
    return text;
  }
  if (Array.isArray(value)) return value.map((item) => redactValue(item, counter));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactValue(item, counter)]));
  }
  return value;
}

export function redactForCloud(messages: ProviderMessage[]): CloudRedaction {
  const counter = { n: 0 };
  const out = messages.map((message) => {
    const { text, count } = redactHigh(message.content);
    counter.n += count;
    if (!message.tool_calls?.length) return count ? { ...message, content: text } : message;
    return {
      ...message,
      content: text,
      tool_calls: message.tool_calls.map((call) => ({
        ...call,
        function: { ...call.function, arguments: redactValue(call.function.arguments, counter) as Record<string, unknown> },
      })),
    };
  });
  return { messages: out, redacted: counter.n };
}
