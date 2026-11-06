import { useMemo, type CSSProperties } from 'react';
import { generateHTML } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { MarkdownManager } from '@tiptap/markdown';

const extensions = [StarterKit];
let manager: MarkdownManager | null = null;

/** Markdown -> HTML through the same TipTap schema as the editor (no raw HTML passes through). */
function toHtml(markdown: string): string {
  manager ??= new MarkdownManager({ extensions });
  return generateHTML(manager.parse(markdown), extensions);
}

/** Read-only rendering of a markdown description, without an editor instance. */
export function MarkdownView({ value, style }: { value: string; style?: CSSProperties }) {
  const html = useMemo(() => toHtml(value), [value]);
  return (
    <div
      className="md-view"
      style={style}
      // Links open on their own without opening the task row
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a')) e.stopPropagation();
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
