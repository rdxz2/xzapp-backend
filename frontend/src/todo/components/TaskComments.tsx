import { useState, type KeyboardEvent } from "react";
import {
  App,
  Avatar,
  Button,
  Empty,
  Flex,
  Skeleton,
  Tag,
  Tooltip,
  Typography,
  theme,
} from "antd";
import {
  DeleteOutlined,
  EditOutlined,
  RobotOutlined,
  UserOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import relativeTime from "dayjs/plugin/relativeTime";
import {
  createComment,
  deleteComment,
  errorMessage,
  getComments,
  updateComment,
} from "../api";
import type { Comment } from "../types";
import { useLoader } from "../hooks/useLoader";
import { MarkdownEditor } from "./MarkdownEditor";
import { MarkdownView } from "./MarkdownView";
import { ShowMore } from "./ShowMore";

dayjs.extend(relativeTime);

/** Cmd/Ctrl+Enter submits; caught in the capture phase so the editor does not insert a line break. */
function submitOnModEnter(submit: () => void) {
  return (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
      submit();
    }
  };
}

interface ItemProps {
  comment: Comment;
  onSaved: (comment: Comment) => void;
  onDelete: (comment: Comment) => void;
}

function CommentItem({ comment, onSaved, onDelete }: ItemProps) {
  const { token } = theme.useToken();
  const { message } = App.useApp();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const editing = draft !== null;
  // auto_now and auto_now_add differ by microseconds on create
  const edited =
    dayjs(comment.updated_at).diff(comment.created_at, "second") >= 1;

  const save = async () => {
    if (draft === null || !draft.trim() || saving) return;
    setSaving(true);
    try {
      onSaved(await updateComment(comment.id, draft));
      setDraft(null);
    } catch (err) {
      message.error(errorMessage(err, "Could not save the comment"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Flex gap={12} align="flex-start">
      <Avatar
        size="small"
        icon={comment.is_mcp ? <RobotOutlined /> : <UserOutlined />}
        style={{
          backgroundColor: comment.is_mcp
            ? token.colorInfo
            : token.colorPrimary,
          flexShrink: 0,
          marginTop: 2,
        }}
      />
      <Flex vertical gap={4} style={{ flex: 1, minWidth: 0 }}>
        <Flex align="center" gap={8} wrap>
          <Typography.Text strong>{comment.user.name}</Typography.Text>
          {comment.is_mcp && (
            <Tag color="blue" style={{ margin: 0 }}>
              MCP
            </Tag>
          )}
          <Tooltip title={dayjs(comment.created_at).format("D MMM YYYY HH:mm")}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {dayjs(comment.created_at).fromNow()}
              {edited ? " · edited" : ""}
            </Typography.Text>
          </Tooltip>
          {!editing && (
            <Flex gap={2} style={{ marginLeft: "auto" }}>
              {/* Agent comments are theirs to rewrite; the UI only edits the user's own */}
              {!comment.is_mcp && (
                <Tooltip title="Edit">
                  <Button
                    type="text"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => setDraft(comment.body)}
                    aria-label="Edit comment"
                  />
                </Tooltip>
              )}
              <Tooltip title="Delete">
                <Button
                  type="text"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => onDelete(comment)}
                  aria-label="Delete comment"
                />
              </Tooltip>
            </Flex>
          )}
        </Flex>
        {editing ? (
          <Flex
            vertical
            gap={8}
            onKeyDownCapture={submitOnModEnter(() => void save())}
          >
            <MarkdownEditor
              value={comment.body}
              onChange={setDraft}
              placeholder="Write a comment…"
            />
            <Flex gap={8} justify="flex-end">
              <Button size="small" onClick={() => setDraft(null)}>
                Cancel
              </Button>
              <Button
                size="small"
                type="primary"
                loading={saving}
                disabled={!draft.trim()}
                onClick={() => void save()}
              >
                Save
              </Button>
            </Flex>
          </Flex>
        ) : (
          <ShowMore lines={30}>
            <MarkdownView value={comment.body} />
          </ShowMore>
        )}
      </Flex>
    </Flex>
  );
}

/** Comments of a task, newest first, under a composer (`inline`: no heading and no composer, posting happens on the task page). Comments written through the MCP server carry an "MCP" tag. */
export function TaskComments({
  taskId,
  inline = false,
}: {
  taskId: number;
  inline?: boolean;
}) {
  const { message, modal } = App.useApp();
  const { data, error, loading, reload, setData } = useLoader(
    () => getComments(taskId),
    [taskId],
  );
  const comments = data ?? [];
  const [draft, setDraft] = useState("");
  // Bumped after posting to remount the editor empty
  const [composerKey, setComposerKey] = useState(0);
  const [posting, setPosting] = useState(false);

  const post = async () => {
    if (!draft.trim() || posting) return;
    setPosting(true);
    try {
      const created = await createComment(taskId, draft);
      setData((prev) => [created, ...prev]);
      setDraft("");
      setComposerKey((k) => k + 1);
    } catch (err) {
      message.error(errorMessage(err, "Could not add the comment"));
    } finally {
      setPosting(false);
    }
  };

  const remove = (comment: Comment) => {
    modal.confirm({
      title: "Delete this comment?",
      content: "This cannot be undone.",
      okText: "Delete",
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await deleteComment(comment.id);
          setData((prev) => prev.filter((c) => c.id !== comment.id));
        } catch (err) {
          message.error(errorMessage(err, "Could not delete the comment"));
        }
      },
    });
  };

  return (
    <Flex vertical gap={12}>
      {!inline && (
        <Typography.Title level={5} style={{ margin: 0 }}>
          Comments
          {comments.length > 0 && (
            <Typography.Text
              type="secondary"
              style={{ fontWeight: 400, marginLeft: 8 }}
            >
              {comments.length}
            </Typography.Text>
          )}
        </Typography.Title>
      )}

      {!inline && (
        <Flex
          vertical
          gap={8}
          onKeyDownCapture={submitOnModEnter(() => void post())}
        >
          <MarkdownEditor
            key={composerKey}
            value=""
            onChange={setDraft}
            placeholder="Write a comment…"
            compact={false}
          />
          <Flex justify="flex-end" align="center" gap={12}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Ctrl/⌘ + Enter to send
            </Typography.Text>
            <Button
              type="primary"
              loading={posting}
              disabled={!draft.trim()}
              onClick={() => void post()}
            >
              Comment
            </Button>
          </Flex>
        </Flex>
      )}

      {loading && !data ? (
        <Skeleton active paragraph={{ rows: 2 }} />
      ) : error ? (
        <Typography.Text type="danger">
          Could not load the comments. <a onClick={reload}>Retry</a>
        </Typography.Text>
      ) : comments.length > 0 ? (
        <Flex vertical gap={16}>
          {comments.map((c) => (
            <CommentItem
              key={c.id}
              comment={c}
              onSaved={(saved) =>
                setData((prev) =>
                  prev.map((x) => (x.id === saved.id ? saved : x)),
                )
              }
              onDelete={remove}
            />
          ))}
        </Flex>
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="No comments yet"
        />
      )}

    </Flex>
  );
}
