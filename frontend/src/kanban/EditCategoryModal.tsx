import React from 'react';
import { Modal, Form, Input, Radio } from 'antd';
import type { FormInstance } from 'antd';
import type { Category } from '../types';

interface EditCategoryModalProps {
  open: boolean;
  editingCategory: Category | null;
  form: FormInstance;
  confirmLoading: boolean;
  onOk: () => void;
  onCancel: () => void;
  onFinish: (values: { name: string; category_type: 'income' | 'expense' }) => void;
}

export const EditCategoryModal: React.FC<EditCategoryModalProps> = ({
  open,
  form,
  confirmLoading,
  onOk,
  onCancel,
  onFinish,
}) => {
  return (
    <Modal
      title="Edit Category"
      open={open}
      onCancel={onCancel}
      onOk={onOk}
      confirmLoading={confirmLoading}
    >
      <Form
        form={form}
        layout="vertical"
        onFinish={onFinish}
      >
        <Form.Item
          name="name"
          label="Category Name"
          rules={[{ required: true, message: 'Please enter category name' }]}
        >
          <Input placeholder="e.g. Food, Groceries, Savings" />
        </Form.Item>

        <Form.Item
          name="category_type"
          label="Category Type"
          rules={[{ required: true }]}
        >
          <Radio.Group
            buttonStyle="solid"
            optionType="button"
            style={{ width: '100%', display: 'flex' }}
          >
            <Radio.Button value="expense" style={{ flex: 1, textAlign: 'center' }}>
              Expense (-)
            </Radio.Button>
            <Radio.Button value="income" style={{ flex: 1, textAlign: 'center' }}>
              Income (+)
            </Radio.Button>
          </Radio.Group>
        </Form.Item>
      </Form>
    </Modal>
  );
};
