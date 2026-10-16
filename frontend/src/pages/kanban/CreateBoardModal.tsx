import React, { useEffect } from 'react';
import { Modal, Form, Input } from 'antd';
import type { FormInstance } from 'antd';

export interface BoardFormValues {
  name: string;
}

export interface CreateBoardModalProps {
  open: boolean;
  confirmLoading?: boolean;
  form?: FormInstance;
  onOk?: () => void;
  onCancel: () => void;
  onFinish: (values: BoardFormValues) => Promise<void> | void;
}

export const CreateBoardModal: React.FC<CreateBoardModalProps> = ({
  open,
  confirmLoading = false,
  form: externalForm,
  onOk,
  onCancel,
  onFinish,
}) => {
  const [internalForm] = Form.useForm();
  const form = externalForm || internalForm;

  useEffect(() => {
    if (open) {
      form.resetFields();
    }
  }, [open, form]);

  const handleCancel = () => {
    form.resetFields();
    onCancel();
  };

  const handleOk = () => {
    if (onOk) {
      onOk();
    } else {
      form.submit();
    }
  };

  return (
    <Modal
      title="Create New Board"
      open={open}
      onCancel={handleCancel}
      onOk={handleOk}
      confirmLoading={confirmLoading}
      mask={{ closable: !confirmLoading }}
      closable={!confirmLoading}
      okText="Create"
      cancelButtonProps={{ disabled: confirmLoading }}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={onFinish}
      >
        {/* Hidden native submit button enables 'Enter' key submission */}
        <button type="submit" style={{ display: 'none' }} tabIndex={-1} />

        <Form.Item
          name="name"
          label="Board Name"
          rules={[{ required: true, message: 'Please enter board name' }]}
        >
          <Input placeholder="e.g. Monthly Budget, Jajan Bulanan" autoFocus />
        </Form.Item>

      </Form>
    </Modal>
  );
};
