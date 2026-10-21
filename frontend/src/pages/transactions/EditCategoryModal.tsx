import React, { useEffect } from 'react';
import { Alert, Modal, Form, Input, Button, Popconfirm, Typography } from 'antd';
import { DeleteOutlined, LockOutlined } from '@ant-design/icons';
import type { BudgetMode, Category } from '../../types';
import { BudgetModeField } from './BudgetModeField';
import { CategoryColorField } from './CategoryColorField';

export interface CategoryFormValues {
  name: string;
  /** '#rrggbb' */
  color: string;
  /** Absent for the income category (the field is not shown) */
  budget_mode?: BudgetMode;
}

export interface EditCategoryModalProps {
  open: boolean;
  initialData?: Category | null;
  /** MOB the category is removed from when deleted */
  mob: string;
  confirmLoading?: boolean;
  deleteLoading?: boolean;
  onCancel: () => void;
  onFinish: (values: CategoryFormValues) => Promise<void> | void;
  onDelete?: () => Promise<void> | void;
}

export const EditCategoryModal: React.FC<EditCategoryModalProps> = ({
  open,
  initialData,
  mob,
  confirmLoading = false,
  deleteLoading = false,
  onCancel,
  onFinish,
  onDelete,
}) => {
  const [form] = Form.useForm();
  const isIncome = !!initialData?.is_income;
  const budgetMode = Form.useWatch<BudgetMode | undefined>('budget_mode', form);

  useEffect(() => {
    if (open && initialData) {
      form.setFieldsValue({ name: initialData.name, color: initialData.color, budget_mode: initialData.budget_mode });
    } else if (open) {
      form.resetFields();
    }
  }, [open, initialData, form]);

  const handleCancel = () => {
    form.resetFields();
    onCancel();
  };

  return (
    <Modal
      title="Edit Category"
      open={open}
      onCancel={handleCancel}
      confirmLoading={confirmLoading}
      mask={{ closable: !confirmLoading && !deleteLoading }}
      closable={!confirmLoading && !deleteLoading}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          {isIncome ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              <LockOutlined /> Income category: can be renamed, not deleted
            </Typography.Text>
          ) : onDelete ? (
            <Popconfirm
              title="Delete category?"
              description={`Removes it and its transactions from ${mob} onward. Earlier months stay as they are.`}
              onConfirm={onDelete}
              okText="Yes"
              cancelText="No"
              placement="topLeft"
              okButtonProps={{ danger: true, loading: deleteLoading }}
              disabled={confirmLoading || deleteLoading}
            >
              <Button danger loading={deleteLoading} disabled={confirmLoading || deleteLoading} icon={<DeleteOutlined />}>
                Delete Category
              </Button>
            </Popconfirm>
          ) : (
            <div />
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={handleCancel} disabled={confirmLoading || deleteLoading}>
              Cancel
            </Button>
            <Button type="primary" loading={confirmLoading} disabled={deleteLoading} onClick={() => form.submit()}>
              Save
            </Button>
          </div>
        </div>
      }
    >
      <Form form={form} layout="vertical" onFinish={onFinish}>
        {/* Hidden native submit button enables 'Enter' key submission */}
        <button type="submit" style={{ display: 'none' }} tabIndex={-1} />

        <Form.Item
          name="name"
          label="Category Name"
          extra="Each name can only be used once per board."
          rules={[{ required: true, whitespace: true, message: 'Please enter category name' }]}
        >
          <Input placeholder="e.g. Food, Groceries, Savings" autoFocus />
        </Form.Item>

        {!isIncome && <BudgetModeField />}
        {!isIncome && budgetMode && budgetMode !== initialData?.budget_mode && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
            title="The budget mode applies to the whole history of this category: carry-over and the unallocated pool of earlier months are recalculated."
          />
        )}

        <CategoryColorField />
      </Form>
    </Modal>
  );
};
