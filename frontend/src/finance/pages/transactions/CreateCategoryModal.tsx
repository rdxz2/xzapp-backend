import React, { useEffect } from 'react';
import { Modal, Form, Input } from 'antd';
import { randomCategoryColor } from '../../utils/categoryColors';
import { BudgetModeField } from './BudgetModeField';
import { CategoryColorField } from './CategoryColorField';
import type { CategoryFormValues } from './EditCategoryModal';

export interface CreateCategoryModalProps {
  open: boolean;
  confirmLoading?: boolean;
  onCancel: () => void;
  onFinish: (values: CategoryFormValues) => Promise<void> | void;
}

export const CreateCategoryModal: React.FC<CreateCategoryModalProps> = ({
  open,
  confirmLoading = false,
  onCancel,
  onFinish,
}) => {
  const [form] = Form.useForm();

  useEffect(() => {
    // Each new category starts with a random pool color the user can change
    if (open) {
      form.resetFields();
      form.setFieldsValue({ color: randomCategoryColor(), budget_mode: 'flow' });
    }
  }, [open, form]);

  const handleCancel = () => {
    form.resetFields();
    onCancel();
  };

  return (
    <Modal
      title="Create Category"
      open={open}
      onCancel={handleCancel}
      onOk={() => form.submit()}
      confirmLoading={confirmLoading}
      mask={{ closable: !confirmLoading }}
      closable={!confirmLoading}
      okText="Create"
      cancelButtonProps={{ disabled: confirmLoading }}
    >
      <Form form={form} layout="vertical" onFinish={onFinish}>
        {/* Hidden native submit button enables 'Enter' key submission */}
        <button type="submit" style={{ display: 'none' }} tabIndex={-1} />

        <Form.Item
          name="name"
          label="Category Name"
          extra="Using a deleted category's name brings it back."
          rules={[{ required: true, whitespace: true, message: 'Please enter category name' }]}
        >
          <Input placeholder="e.g. Food, Groceries, Snacking, Bills" autoFocus />
        </Form.Item>

        <BudgetModeField />

        <CategoryColorField />
      </Form>
    </Modal>
  );
};
