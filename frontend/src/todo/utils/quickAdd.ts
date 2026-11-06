import * as chrono from 'chrono-node';
import type { Priority } from '../types';

export type TokenType = 'tag' | 'priority' | 'date';

export interface Token {
  type: TokenType;
  start: number;
  end: number;
}

export interface ParsedQuickAdd {
  title: string;
  tags: string[];
  priority: Priority | null;
  deadline: Date | null;
  /** false when the text names a day without a time ("tomorrow") */
  hasTime: boolean;
  tokens: Token[];
}

const TAG_RE = /(^|\s)@([^\s@]+)/g;
const PRIORITY_RE = /(^|\s)(p[1-4])(?=\s|$)/gi;

/**
 * Todoist-style quick add: `@tag`, `p1`..`p4` and a natural-language date/time
 * ("tomorrow 5pm", "next fri", "in 3 days at 10:30") are pulled out of the text;
 * what is left becomes the title.
 */
export function parseQuickAdd(text: string, options: { ignoreDate?: boolean; now?: Date } = {}): ParsedQuickAdd {
  const tokens: Token[] = [];
  const tags: string[] = [];
  let priority: Priority | null = null;

  for (const m of text.matchAll(TAG_RE)) {
    const start = m.index + m[1].length;
    tokens.push({ type: 'tag', start, end: start + 1 + m[2].length });
    if (!tags.some((t) => t.toLowerCase() === m[2].toLowerCase())) tags.push(m[2]);
  }
  for (const m of text.matchAll(PRIORITY_RE)) {
    const start = m.index + m[1].length;
    tokens.push({ type: 'priority', start, end: start + m[2].length });
    priority = Number(m[2][1]) as Priority; // the last one wins
  }

  let deadline: Date | null = null;
  let hasTime = false;
  if (!options.ignoreDate) {
    const overlaps = (start: number, end: number) => tokens.some((t) => start < t.end && t.start < end);
    const result = chrono
      .parse(text, options.now ?? new Date(), { forwardDate: true })
      .find((r) => !overlaps(r.index, r.index + r.text.length));
    if (result) {
      tokens.push({ type: 'date', start: result.index, end: result.index + result.text.length });
      hasTime = result.start.isCertain('hour');
      deadline = result.start.date();
      if (!hasTime) {
        deadline.setHours(23, 59, 59, 0);
      }
    }
  }

  tokens.sort((a, b) => a.start - b.start);
  let title = '';
  let cursor = 0;
  for (const t of tokens) {
    title += text.slice(cursor, t.start);
    cursor = t.end;
  }
  title += text.slice(cursor);
  title = title.replace(/\s+/g, ' ').trim();

  return { title, tags, priority, deadline, hasTime, tokens };
}
