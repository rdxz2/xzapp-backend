import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { Flex, Input, Modal, Spin, Typography, theme, type InputRef } from 'antd';
import { CommentOutlined, SearchOutlined } from '@ant-design/icons';
import Highlighter from 'react-highlight-words';
import { useNavigate } from 'react-router';
import { getTasks } from '../api';
import type { Task } from '../types';
import { useLoader } from '../hooks/useLoader';
import { ProjectBadge } from './ProjectBadge';

const DEBOUNCE_MS = 500;
const LIMIT = 50;
const SNIPPET_LENGTH = 140;

/** Markdown -> one line of plain text. */
const plainText = (markdown: string) =>
  markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`#>~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The description around the first matching word ('' when no word is in it). */
function snippet(description: string, words: string[]): string {
  const text = plainText(description);
  const lower = text.toLowerCase();
  const hits = words.map((w) => lower.indexOf(w.toLowerCase())).filter((i) => i >= 0);
  if (!hits.length) return '';
  const start = Math.max(0, Math.min(...hits) - 30);
  const end = start + SNIPPET_LENGTH;
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

/** `/` types a slash in these, so it only opens the search elsewhere */
const TYPING_TARGETS = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/**
 * `/` (outside text fields and modals) or Ctrl/Cmd+K (also from text fields) opens a floating search
 * over every task (title and description): type, the results list appears 0.5s after typing stops,
 * arrow keys pick one, Enter or a click opens it; Esc closes.
 */
export function TaskSearchBar() {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<InputRef>(null);

  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (e.altKey || e.repeat) return;
      const target = e.target instanceof Element ? e.target : null;
      const isCtrlK = (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k';
      const isSlash = e.key === '/' && !e.ctrlKey && !e.metaKey && !target?.closest(TYPING_TARGETS);
      if (!isCtrlK && !isSlash) return;
      const inModal = target?.closest('.ant-modal');
      // Another dialog (edit, move, confirm) keeps the keyboard; our own palette just swallows the browser's shortcut
      if (inModal && !inModal.classList.contains('task-search-modal')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  return (
    <Modal
      open={open}
      onCancel={() => setOpen(false)}
      afterOpenChange={(visible) => {
        if (visible) inputRef.current?.focus();
      }}
      className="task-search-modal"
      footer={null}
      closable={false}
      destroyOnHidden
      width={640}
      style={{ top: 96 }}
      styles={{ body: { padding: 0 } }}
    >
      <TaskSearchPanel inputRef={inputRef} onClose={() => setOpen(false)} />
    </Modal>
  );
}

function TaskSearchPanel({ inputRef, onClose }: { inputRef: RefObject<InputRef | null>; onClose: () => void }) {
  const navigate = useNavigate();
  const { token } = theme.useToken();
  const [value, setValue] = useState('');
  /** The text being searched: follows `value` once typing has stopped for DEBOUNCE_MS */
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const { data, error, loading } = useLoader(
    // One more than shown, to know whether there are more matches
    async (): Promise<Task[]> => (query ? getTasks({ q: query, completed: 'all', limit: LIMIT + 1 }) : []),
    [query],
  );
  const waiting = value.trim() !== query || loading;
  const results = waiting || !data ? [] : data.slice(0, LIMIT);
  const words = query.split(/\s+/).filter(Boolean);
  const current = Math.min(active, results.length - 1);

  const change = (text: string) => {
    setValue(text);
    setActive(0);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setQuery(text.trim()), DEBOUNCE_MS);
  };

  const open = (task: Task) => {
    onClose();
    navigate(`/todo/tasks/${task.id}`);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!results.length) return;
      setActive((current + (e.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length);
      return;
    }
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    // Enter before the debounce fired: search right away
    if (value.trim() !== query) {
      window.clearTimeout(timer.current);
      setQuery(value.trim());
      return;
    }
    if (results[current]) open(results[current]);
  };

  const mark = { background: token.yellow5, color: token.colorText, padding: '0 2px', borderRadius: 3 };

  return (
    <Flex vertical>
      <Input
        ref={inputRef}
        autoFocus
        size="large"
        variant="borderless"
        prefix={<SearchOutlined style={{ color: token.colorTextSecondary }} />}
        suffix={waiting && value.trim() ? <Spin size="small" /> : undefined}
        placeholder="Search tasks (title and description)…"
        value={value}
        onChange={(e) => change(e.target.value)}
        onKeyDown={onKeyDown}
        aria-label="Search tasks"
        style={{ padding: '12px 16px' }}
      />
      {query && !waiting && (
        <div style={{ borderTop: `1px solid ${token.colorBorderSecondary}`, maxHeight: '60vh', overflowY: 'auto' }}>
          {error ? (
            <Typography.Text type="danger" style={{ display: 'block', padding: 16 }}>
              Search failed.
            </Typography.Text>
          ) : !results.length ? (
            <Typography.Text type="secondary" style={{ display: 'block', padding: 16 }}>
              No tasks match “{query}”.
            </Typography.Text>
          ) : (
            <div role="listbox">
              {results.map((task, i) => {
                const text = snippet(task.description, words);
                return (
                  <div
                    key={task.id}
                    role="option"
                    aria-selected={i === current}
                    ref={(el) => {
                      if (el && i === current) el.scrollIntoView({ block: 'nearest' });
                    }}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => open(task)}
                    style={{
                      padding: '10px 16px',
                      cursor: 'pointer',
                      background: i === current ? token.colorFillTertiary : undefined,
                      opacity: task.is_completed ? 0.6 : 1,
                    }}
                  >
                    <Typography.Text type="secondary" style={{ fontSize: 12, display: 'inline-flex', gap: 4, minWidth: 0 }}>
                      <ProjectBadge project={task.project_detail} />
                      {task.ancestors.map((a) => (
                        <Flex key={a.id} gap={4} style={{ minWidth: 0 }}>
                          <span>›</span>
                          <Typography.Text type="secondary" ellipsis style={{ fontSize: 12, maxWidth: 140 }}>
                            {a.title}
                          </Typography.Text>
                        </Flex>
                      ))}
                    </Typography.Text>
                    <Flex align="baseline" gap={8}>
                      <Typography.Text
                        delete={task.is_completed}
                        style={{ fontSize: 14, fontWeight: 500, wordBreak: 'break-word', minWidth: 0 }}
                      >
                        <Highlighter
                          searchWords={words}
                          textToHighlight={task.title}
                          autoEscape
                          highlightStyle={mark}
                        />
                      </Typography.Text>
                      <Typography.Text type="secondary" style={{ fontSize: 12, flexShrink: 0 }}>
                        #{task.id}
                      </Typography.Text>
                      {task.comment_count > 0 && (
                        <Typography.Text type="secondary" style={{ fontSize: 12, flexShrink: 0 }}>
                          <CommentOutlined /> {task.comment_count}
                        </Typography.Text>
                      )}
                    </Flex>
                    {text && (
                      <Typography.Text type="secondary" style={{ fontSize: 13, display: 'block', wordBreak: 'break-word' }}>
                        <Highlighter searchWords={words} textToHighlight={text} autoEscape highlightStyle={mark} />
                      </Typography.Text>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      <Typography.Text
        type="secondary"
        style={{ fontSize: 12, padding: '8px 16px', borderTop: `1px solid ${token.colorBorderSecondary}` }}
      >
        {data && data.length > LIMIT && !waiting ? `Showing the first ${LIMIT} matches · ` : ''}↑↓ to pick · Enter to open · Esc to
        close
      </Typography.Text>
    </Flex>
  );
}
