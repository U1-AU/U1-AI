export interface FoundCall {
  name: string;
  args: Record<string, unknown>;
}

function fromJson(text: string): FoundCall | undefined {
  try {
    const value = JSON.parse(text) as Record<string, unknown>;
    const inner = (value.function ?? value) as Record<string, unknown>;
    const raw = inner.arguments ?? inner.parameters ?? inner.args ?? {};
    const args = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return typeof inner.name === 'string' && args && typeof args === 'object' ? { name: inner.name, args } : undefined;
  } catch {
    return undefined;
  }
}

function fromTags(text: string): FoundCall | undefined {
  const match = text.match(/^\s*<function=([\w-]+)>([\s\S]*?)(?:<\/function>)?\s*$/);
  if (!match) return undefined;
  const args: Record<string, unknown> = {};
  for (const [, name, value] of match[2].matchAll(/<parameter=([\w-]+)>\n?([\s\S]*?)\n?<\/parameter>/g)) {
    args[name] = value === 'true' ? true : value === 'false' ? false : value;
  }
  return { name: match[1], args };
}

/**
 * Finds tool calls that a local model wrote in its answer instead of sending them properly.
 * They count only at the very end of the answer, so an example in the middle of a text never runs.
 */
export function findWrittenCalls(answer: string, known: ReadonlySet<string>): { calls: FoundCall[]; text: string } {
  const calls: FoundCall[] = [];
  let text = answer.trimEnd();
  const endings: Array<[RegExp, (body: string) => FoundCall | undefined]> = [
    [/<tool_call>((?:(?!<tool_call>)[\s\S])*?)<\/tool_call>$/, (body) => fromJson(body) ?? fromTags(body)],
    [/(<function=[\w-]+>(?:(?!<function=)[\s\S])*<\/function>)(?:\s*<\/tool_call>)?$/, fromTags],
    [/```(?:json|tool_call)?[ \t]*\n((?:(?!```)[\s\S])*?)\n?```$/, fromJson],
    [/(?:^|\n)(\{(?:(?!\n\{)[\s\S])*\})$/, fromJson],
  ];
  search: while (calls.length < 10) {
    for (const [pattern, read] of endings) {
      const match = text.match(pattern);
      const call = match && read(match[1]);
      if (!match || !call || !known.has(call.name)) continue;
      calls.unshift(call);
      text = text.slice(0, match.index).trimEnd();
      continue search;
    }
    break;
  }
  return { calls, text };
}

/** Notices when a model repeats the same action and gets the same result. */
export class RepeatGuard {
  private seen = new Map<string, number>();

  /** How often this action has now given this result */
  count(name: string, args: unknown, result: string): number {
    const key = JSON.stringify([name, args, result]);
    const count = (this.seen.get(key) ?? 0) + 1;
    this.seen.set(key, count);
    return count;
  }
}
