import { useEffect, useState } from 'react';
import { App, Checkbox, theme, DatePicker, Flex, Form, Input, Modal, Segmented, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { errorMessage, getTags, updateTask } from '../api';
import type { Priority, Tag, Task } from '../types';
import { allDayDeadline } from '../utils/deadline';
import { PRIORITIES, priorityColor } from '../utils/priority';
import { MarkdownEditor } from './MarkdownEditor';

interface Props {
  task: Task | null;
  onClose: () => void;
  onSaved: (task: Task) => void;
}

interface Values {
  title: string;
  deadline: Dayjs | null;
  allDay: boolean;
  priority: Priority;
  tags: string[];
  description: string;
}

export function TaskEditModal({ task, onClose, onSaved }: Props) {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const [form] = Form.useForm<Values>();
  const [tags, setTags] = useState<Tag[]>([]);
  const [saving, setSaving] = useState(false);
  const allDay = Form.useWatch('allDay', form);

  useEffect(() => {
    if (task) getTags().then(setTags).catch(() => setTags([]));
  }, [task]);

  const initialValues: Partial<Values> | undefined = task
    ? {
        title: task.title,
        deadline: task.deadline ? dayjs(task.deadline) : null,
        allDay: !!task.deadline && !task.deadline_has_time,
        priority: task.priority,
        tags: task.tags.map((t) => t.name),
        description: task.description,
      }
    : undefined;

  const save = async () => {
    if (!task) return;
    const values = await form.validateFields();
    setSaving(true);
    try {
      const deadline = values.deadline
        ? (values.allDay ? allDayDeadline(values.deadline) : values.deadline.second(0).millisecond(0)).toISOString()
        : null;
      const saved = await updateTask(task.id, {
        title: values.title,
        deadline,
        deadline_has_time: !values.allDay,
        priority: values.priority,
        tag_names: values.tags,
        description: values.description,
      });
      message.success('Task saved');
      onSaved(saved);
    } catch (err) {
      message.error(errorMessage(err, 'Could not save the task'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Edit task"
      open={!!task}
      onCancel={onClose}
      onOk={() => void save()}
      okText="Save"
      confirmLoading={saving}
      destroyOnHidden
      width={640}
    >
      <Form form={form} layout="vertical" requiredMark={false} preserve={false} initialValues={initialValues}>
        <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true, message: 'Title is required' }]}>
          <Input maxLength={500} onPressEnter={() => void save()} />
        </Form.Item>
        <Flex gap={16} wrap>
          <Form.Item label="Deadline" style={{ flex: 1, minWidth: 220 }}>
            <Flex gap={8} align="center">
              <Form.Item name="deadline" noStyle>
                <DatePicker
                  showTime={allDay ? false : { format: 'HH:mm', minuteStep: 5 }}
                  format={allDay ? 'ddd, D MMM YYYY' : 'ddd, D MMM YYYY HH:mm'}
                  style={{ flex: 1 }}
                  needConfirm={false}
                />
              </Form.Item>
              <Form.Item name="allDay" valuePropName="checked" noStyle>
                <Checkbox>All day</Checkbox>
              </Form.Item>
            </Flex>
          </Form.Item>
          <Form.Item name="priority" label="Priority">
            <Segmented
              options={PRIORITIES.map((p) => ({
                value: p,
                label: <span style={{ color: priorityColor(p, token), fontWeight: 600 }}>P{p}</span>,
              }))}
            />
          </Form.Item>
        </Flex>
        <Form.Item name="tags" label="Tags" extra="Type a new name to create a tag">
          <Select
            mode="tags"
            tokenSeparators={[' ', ',']}
            options={tags.map((t) => ({ value: t.name, label: `@${t.name}` }))}
            placeholder="Add tags"
          />
        </Form.Item>
        <Form.Item name="description" label="Description" valuePropName="value" trigger="onChange">
          <DescriptionField />
        </Form.Item>
      </Form>
    </Modal>
  );
}

/** Form adapter: MarkdownEditor only reads its initial value. */
function DescriptionField({ value, onChange }: { value?: string; onChange?: (v: string) => void }) {
  return <MarkdownEditor value={value ?? ''} onChange={onChange} placeholder="Notes, links, checklists… (markdown)" />;
}
