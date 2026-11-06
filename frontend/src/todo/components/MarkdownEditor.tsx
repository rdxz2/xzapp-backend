import { useEffect, type ReactNode } from 'react';
import { Button, Divider, Flex, Tooltip, theme } from 'antd';
import {
  BoldOutlined,
  CodeOutlined,
  ItalicOutlined,
  OrderedListOutlined,
  StrikethroughOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { Markdown } from '@tiptap/markdown';

interface Props {
  value: string;
  onChange?: (markdown: string) => void;
  onBlur?: (markdown: string) => void;
  placeholder?: string;
  /** Show the toolbar only while focused (inline editing) */
  compact?: boolean;
}

function ToolbarButton({
  title,
  icon,
  active,
  onClick,
}: {
  title: string;
  icon: ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip title={title} mouseEnterDelay={0.5}>
      <Button
        size="small"
        type={active ? 'primary' : 'text'}
        ghost={false}
        icon={icon}
        aria-label={title}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClick}
      />
    </Tooltip>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      codeBlock: e.isActive('codeBlock'),
    }),
  });
  const chain = () => editor.chain().focus();
  const text = (label: string) => <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>;
  return (
    <Flex wrap gap={2} align="center">
      <ToolbarButton title="Bold" icon={<BoldOutlined />} active={state.bold} onClick={() => chain().toggleBold().run()} />
      <ToolbarButton title="Italic" icon={<ItalicOutlined />} active={state.italic} onClick={() => chain().toggleItalic().run()} />
      <ToolbarButton title="Strikethrough" icon={<StrikethroughOutlined />} active={state.strike} onClick={() => chain().toggleStrike().run()} />
      <ToolbarButton title="Inline code" icon={<CodeOutlined />} active={state.code} onClick={() => chain().toggleCode().run()} />
      <Divider orientation="vertical" />
      <ToolbarButton title="Heading" icon={text('H2')} active={state.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()} />
      <ToolbarButton title="Subheading" icon={text('H3')} active={state.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()} />
      <ToolbarButton title="Bullet list" icon={<UnorderedListOutlined />} active={state.bullet} onClick={() => chain().toggleBulletList().run()} />
      <ToolbarButton title="Numbered list" icon={<OrderedListOutlined />} active={state.ordered} onClick={() => chain().toggleOrderedList().run()} />
      <ToolbarButton title="Quote" icon={text('❝')} active={state.quote} onClick={() => chain().toggleBlockquote().run()} />
      <ToolbarButton title="Code block" icon={text('{ }')} active={state.codeBlock} onClick={() => chain().toggleCodeBlock().run()} />
    </Flex>
  );
}

/** WYSIWYG editor that reads and writes markdown (TipTap + @tiptap/markdown). */
export function MarkdownEditor({ value, onChange, onBlur, placeholder = 'Description', compact = false }: Props) {
  const { token } = theme.useToken();
  const editor = useEditor({
    extensions: [StarterKit, Placeholder.configure({ placeholder }), Markdown],
    content: value,
    contentType: 'markdown',
    onUpdate: ({ editor: e }) => onChange?.(e.getMarkdown()),
    onBlur: ({ editor: e }) => onBlur?.(e.getMarkdown()),
  });
  const focused = useEditorState({ editor, selector: ({ editor: e }) => e?.isFocused ?? false });

  // Follow outside changes (another save, a different task) unless the user is typing
  useEffect(() => {
    if (!editor || editor.isFocused) return;
    if (editor.getMarkdown() !== value) {
      editor.commands.setContent(value, { contentType: 'markdown', emitUpdate: false });
    }
  }, [editor, value]);

  if (!editor) return null;
  const showToolbar = !compact || focused;
  return (
    <div
      className="md-editor"
      onClick={() => !editor.isFocused && editor.commands.focus()}
      style={{
        border: `1px solid ${focused ? token.colorPrimary : compact ? 'transparent' : token.colorBorder}`,
        borderRadius: token.borderRadiusLG,
        background: compact && !focused ? 'transparent' : token.colorBgContainer,
        transition: 'border-color 0.2s',
        cursor: 'text',
      }}
    >
      {showToolbar && (
        <div style={{ padding: '4px 6px', borderBottom: `1px solid ${token.colorBorderSecondary}` }}>
          <Toolbar editor={editor} />
        </div>
      )}
      <div style={{ padding: '8px 12px' }}>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
