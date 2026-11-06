import { useEffect, useState } from 'react';
import { App, Modal, TreeSelect, Typography } from 'antd';
import { errorMessage, getProjects, getTasks, moveTask } from '../api';
import { MAX_DEPTH, type Task } from '../types';

interface Props {
  task: Task | null;
  onClose: () => void;
  onMoved: (task: Task) => void;
}

interface Node {
  id: string;
  pId?: string;
  value: string;
  title: string;
  isLeaf: boolean;
  disabled?: boolean;
}

const taskNode = (t: Task, moving: Task): Node => ({
  id: `t-${t.id}`,
  pId: t.parent ? `t-${t.parent}` : `p-${t.project}`,
  value: `t-${t.id}`,
  title: t.title,
  // The moving task cannot go under itself, and its own subtree is never expanded
  isLeaf: t.id === moving.id || t.child_count === 0,
  disabled: t.id === moving.id || t.depth >= MAX_DEPTH,
});

/** Pick a new parent: a project (top level) or any open task, loaded lazily as the tree expands. */
export function MoveTaskModal({ task, onClose, onMoved }: Props) {
  const { message } = App.useApp();
  const [nodes, setNodes] = useState<Node[]>([]);
  const [target, setTarget] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!task) return;
    getProjects()
      .then((projects) =>
        setNodes(projects.map((p) => ({ id: `p-${p.id}`, value: `p-${p.id}`, title: `${p.emoji ? `${p.emoji} ` : ''}${p.name}`, isLeaf: false }))),
      )
      .catch((err) => message.error(errorMessage(err)));
  }, [task, message]);

  const loadData = async (node: Record<string, unknown>) => {
    if (!task || typeof node.value !== 'string') return;
    const [kind, raw] = node.value.split('-');
    const id = Number(raw);
    const children = await getTasks(
      kind === 'p' ? { project: id, parent: 'root', completed: 'false' } : { parent: id, completed: 'false' },
    );
    setNodes((prev) => [...prev, ...children.filter((c) => !prev.some((n) => n.id === `t-${c.id}`)).map((c) => taskNode(c, task))]);
  };

  const save = async () => {
    if (!task || !target) return;
    const [kind, raw] = target.split('-');
    const id = Number(raw);
    setSaving(true);
    try {
      const moved = await moveTask(task.id, kind === 'p' ? { parent: null, project: id } : { parent: id });
      message.success('Task moved');
      onMoved(moved);
    } catch (err) {
      message.error(errorMessage(err, 'Could not move the task'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={task ? `Move "${task.title}"` : 'Move task'}
      open={!!task}
      onCancel={onClose}
      onOk={() => void save()}
      okText="Move"
      okButtonProps={{ disabled: !target }}
      confirmLoading={saving}
      destroyOnHidden
      afterClose={() => {
        setTarget(undefined);
        setNodes([]);
      }}
    >
      <Typography.Paragraph type="secondary">
        Choose a project to make it a top-level task, or a task to nest it under. Its subtasks move with it.
      </Typography.Paragraph>
      <TreeSelect
        style={{ width: '100%' }}
        treeDataSimpleMode
        treeData={nodes}
        loadData={loadData}
        value={target}
        onChange={setTarget}
        placeholder="Select a project or task"
        showSearch
        treeNodeFilterProp="title"
        listHeight={360}
      />
    </Modal>
  );
}
