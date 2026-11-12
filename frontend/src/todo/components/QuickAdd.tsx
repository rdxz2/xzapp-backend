import { useMemo, useRef, useState, type CSSProperties } from 'react';
import { Button, Flex, Tag as AntTag, Tooltip, Typography, theme } from 'antd';
import { CalendarOutlined, FlagOutlined, PlusOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { parseQuickAdd, type ParsedQuickAdd, type TokenType } from '../utils/quickAdd';
import { formatDeadline } from '../utils/deadline';
import { priorityColor } from '../utils/priority';

interface Props {
  onSubmit: (parsed: ParsedQuickAdd) => Promise<void>;
  placeholder?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}

const HELP = (
  <div>
    <div>
      <b>@tag</b> adds a tag (created if new)
    </div>
    <div>
      <b>p1</b>–<b>p4</b> sets the priority (p1 highest)
    </div>
    <div>
      Dates: <i>today</i>, <i>tomorrow 5pm</i>, <i>next fri</i>, <i>in 3 days at 10:30</i>, <i>12 nov</i>
    </div>
    <div>Click × on the date chip if a word was wrongly read as a date.</div>
  </div>
);

/** (?) icon listing the quick add syntax; placed by the page, not inside the input. */
export function QuickAddHelp() {
  const { token } = theme.useToken();
  return (
    <Tooltip title={HELP}>
      <QuestionCircleOutlined style={{ color: token.colorTextTertiary }} />
    </Tooltip>
  );
}

/**
 * Todoist-style one-line task input. The <input> text is transparent and sits over a
 * mirror that paints the same text with the recognized tokens highlighted.
 */
export function QuickAdd({ onSubmit, placeholder = 'Add a task… e.g. Buy milk tomorrow 5pm @errand p2', disabled, autoFocus }: Props) {
  const { token } = theme.useToken();
  const [text, setText] = useState('');
  const [ignoreDate, setIgnoreDate] = useState(false);
  const [focused, setFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const parsed = useMemo(() => parseQuickAdd(text, { ignoreDate }), [text, ignoreDate]);

  const tokenColor: Record<TokenType, string> = {
    tag: token.colorPrimary,
    priority: parsed.priority ? priorityColor(parsed.priority, token) : token.colorText,
    date: token.colorSuccess,
  };
  const tokenBg: Record<TokenType, string> = {
    tag: token.colorPrimaryBg,
    priority: token.colorWarningBg,
    date: token.colorSuccessBg,
  };

  const syncScroll = () => {
    if (mirrorRef.current && inputRef.current) mirrorRef.current.scrollLeft = inputRef.current.scrollLeft;
  };

  const submit = async () => {
    if (!parsed.title || saving) return;
    setSaving(true);
    try {
      await onSubmit(parsed);
      setText('');
      setIgnoreDate(false);
    } finally {
      setSaving(false);
      inputRef.current?.focus();
    }
  };

  const shared: CSSProperties = {
    font: 'inherit',
    fontSize: 15,
    lineHeight: '22px',
    padding: '8px 12px',
    border: '1px solid transparent',
    letterSpacing: 'normal',
    whiteSpace: 'pre',
    boxSizing: 'border-box',
    width: '100%',
    margin: 0,
  };

  const segments: { text: string; type?: TokenType }[] = [];
  let cursor = 0;
  for (const t of parsed.tokens) {
    if (t.start > cursor) segments.push({ text: text.slice(cursor, t.start) });
    segments.push({ text: text.slice(t.start, t.end), type: t.type });
    cursor = t.end;
  }
  segments.push({ text: text.slice(cursor) });

  return (
    <Flex vertical gap={6}>
      <Flex gap={8} align="center">
        <div
          style={{
            position: 'relative',
            flex: 1,
            minWidth: 0,
            background: disabled ? token.colorBgContainerDisabled : token.colorBgContainer,
            borderRadius: token.borderRadiusLG,
            border: `1px solid ${focused ? token.colorPrimary : token.colorBorder}`,
            boxShadow: focused ? `0 0 0 2px ${token.colorPrimaryBg}` : 'none',
            transition: 'border-color 0.2s, box-shadow 0.2s',
          }}
        >
          <div
            ref={mirrorRef}
            aria-hidden
            style={{
              ...shared,
              position: 'absolute',
              inset: 0,
              overflow: 'hidden',
              pointerEvents: 'none',
              color: token.colorText,
              borderWidth: 0,
              padding: '9px 13px',
            }}
          >
            {segments.map((s, i) =>
              s.type ? (
                <span key={i} style={{ color: tokenColor[s.type], background: tokenBg[s.type], borderRadius: 3 }}>
                  {s.text}
                </span>
              ) : (
                <span key={i}>{s.text}</span>
              ),
            )}
          </div>
          <input
            ref={inputRef}
            className="quick-add-input"
            value={text}
            disabled={disabled || saving}
            autoFocus={autoFocus}
            placeholder={placeholder}
            aria-label="Quick add task"
            onChange={(e) => {
              setText(e.target.value);
              if (!e.target.value) setIgnoreDate(false);
              requestAnimationFrame(syncScroll);
            }}
            onScroll={syncScroll}
            onKeyUp={syncScroll}
            onClick={syncScroll}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submit();
              } else if (e.key === 'Escape') {
                setText('');
                setIgnoreDate(false);
              }
            }}
            style={
              {
                ...shared,
                position: 'relative',
                outline: 'none',
                borderWidth: 0,
                padding: '9px 13px',
                caretColor: token.colorText,
                '--quick-add-placeholder': token.colorTextPlaceholder,
              } as CSSProperties
            }
          />
        </div>
        <Button
          type="primary"
          size="large"
          icon={<PlusOutlined />}
          onClick={() => void submit()}
          disabled={!parsed.title || disabled}
          loading={saving}
          aria-label="Add task"
        />
      </Flex>
      <Flex wrap gap={6} align="center" style={{ minHeight: 22 }}>
        {parsed.deadline && (
          <AntTag
            color="success"
            icon={<CalendarOutlined />}
            closable
            onClose={(e) => {
              e.preventDefault();
              setIgnoreDate(true);
            }}
            style={{ marginInlineEnd: 0 }}
          >
            {formatDeadline(parsed.deadline.toISOString(), parsed.hasTime)}
          </AntTag>
        )}
        {parsed.priority && (
          <AntTag
            icon={<FlagOutlined />}
            style={{ marginInlineEnd: 0, color: priorityColor(parsed.priority, token) }}
          >
            P{parsed.priority}
          </AntTag>
        )}
        {parsed.tags.map((t) => (
          <AntTag key={t.toLowerCase()} color="processing" style={{ marginInlineEnd: 0 }}>
            @{t}
          </AntTag>
        ))}
        {ignoreDate && (
          <Typography.Link style={{ fontSize: 12 }} onClick={() => setIgnoreDate(false)}>
            Detect date again
          </Typography.Link>
        )}
      </Flex>
    </Flex>
  );
}
