import { useState } from 'react';
import { App, ColorPicker, Flex, Form, Input, Modal } from 'antd';
import { createProject, errorMessage, updateProject } from '../api';
import type { Project } from '../types';
import { COLOR_POOL, randomColor } from '../utils/colors';

interface Props {
  open: boolean;
  /** Edit this project; create a new one when null */
  project: Project | null;
  onClose: () => void;
  onSaved: (project: Project) => void;
}

interface Values {
  name: string;
  emoji: string;
  color: string;
}

export function ProjectModal({ open, project, onClose, onSaved }: Props) {
  const { message } = App.useApp();
  const [form] = Form.useForm<Values>();
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      const data = { name: values.name, emoji: values.emoji?.trim() ?? '', color: values.color };
      const saved = project ? await updateProject(project.id, data) : await createProject(data);
      message.success(project ? 'Project saved' : 'Project created');
      onSaved(saved);
    } catch (err) {
      message.error(errorMessage(err, 'Could not save the project'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={project ? 'Edit project' : 'New project'}
      open={open}
      onCancel={onClose}
      onOk={() => void save()}
      okText={project ? 'Save' : 'Create'}
      confirmLoading={saving}
      destroyOnHidden
    >
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        preserve={false}
        initialValues={{ name: project?.name ?? '', emoji: project?.emoji ?? '', color: project?.color ?? randomColor() }}
      >
        <Flex gap={12} align="flex-start">
          <Form.Item name="emoji" label="Emoji" style={{ width: 88 }}>
            <Input maxLength={16} placeholder="🏠" style={{ textAlign: 'center' }} />
          </Form.Item>
          <Form.Item
            name="name"
            label="Name"
            style={{ flex: 1 }}
            rules={[{ required: true, whitespace: true, message: 'Name is required' }]}
          >
            <Input maxLength={100} autoFocus onPressEnter={() => void save()} />
          </Form.Item>
        </Flex>
        <Form.Item
          name="color"
          label="Color"
          getValueFromEvent={(color: { toHexString: () => string }) => color.toHexString()}
        >
          <ColorPicker disabledAlpha presets={[{ label: 'Colors', colors: COLOR_POOL }]} showText />
        </Form.Item>
      </Form>
    </Modal>
  );
}
