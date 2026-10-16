import React, { useEffect } from 'react';
import { Modal, Form, Input, InputNumber, Button, Popconfirm, theme } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import type { FormInstance } from 'antd';
import type { Category } from '../../types';
import { HumanAmount } from '../../components/HumanAmount';
import { amountFormatter, amountParser, handleAmountKeyDown, formatCurrency } from '../../utils/formatters';

export interface CategoryFormValues {
  name: string;
  monthly_budget: number;
  starting_balance?: number;
}

export interface EditCategoryModalProps {
  open: boolean;
  initialData?: Category | null;
  /** Backward compatibility alias for initialData */
  editingCategory?: Category | null;
  form?: FormInstance;
  confirmLoading?: boolean;
  deleteLoading?: boolean;
  unallocatedIncome?: number;
  onOk?: () => void;
  onCancel: () => void;
  onFinish: (values: CategoryFormValues) => Promise<void> | void;
  onDelete?: () => Promise<void> | void;
}

export const EditCategoryModal: React.FC<EditCategoryModalProps> = ({
  open,
  initialData,
  editingCategory,
  form: externalForm,
  confirmLoading = false,
  deleteLoading = false,
  unallocatedIncome,
  onOk,
  onCancel,
  onFinish,
  onDelete,
}) => {
  const [internalForm] = Form.useForm();
  const form = externalForm || internalForm;
  const { token } = theme.useToken();
  const categoryData = initialData ?? editingCategory;

  useEffect(() => {
    if (open && categoryData) {
      form.setFieldsValue({
        name: categoryData.name,
        monthly_budget: categoryData.monthly_budget ? parseFloat(categoryData.monthly_budget) : undefined,
        starting_balance: categoryData.starting_balance ? parseFloat(categoryData.starting_balance) : 0,
      });
    } else if (open) {
      form.resetFields();
    }
  }, [open, categoryData, form]);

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
      title="Edit Category"
      open={open}
      onCancel={handleCancel}
      onOk={handleOk}
      confirmLoading={confirmLoading}
      mask={{ closable: !confirmLoading && !deleteLoading }}
      closable={!confirmLoading && !deleteLoading}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          {onDelete ? (
            <Popconfirm
              title="Delete category?"
              description="All transactions in this category will also be deleted."
              onConfirm={onDelete}
              okText="Yes"
              cancelText="No"
              placement="topRight"
              okButtonProps={{ danger: true, loading: deleteLoading }}
              disabled={confirmLoading || deleteLoading}
            >
              <Button
                danger
                loading={deleteLoading}
                disabled={confirmLoading || deleteLoading}
                icon={<DeleteOutlined />}
              >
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
            <Button
              type="primary"
              loading={confirmLoading}
              disabled={deleteLoading}
              onClick={handleOk}
            >
              Save
            </Button>
          </div>
        </div>
      }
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
          label="Category Name"
          rules={[{ required: true, message: 'Please enter category name' }]}
        >
          <Input placeholder="e.g. Food, Groceries, Savings" autoFocus />
        </Form.Item>

        <Form.Item
          name="monthly_budget"
          label="Category Monthly Budget"
          extra={
            unallocatedIncome !== undefined ? (
              <span>
                Unallocated for this month:{' '}
                <HumanAmount
                  value={unallocatedIncome}
                  strong
                  style={{
                    color: unallocatedIncome < 0 ? token.colorError : token.colorSuccess,
                  }}
                />
              </span>
            ) : (
              'Budget portion allocated for this category in this MOB.'
            )
          }
          rules={[
            { required: true, message: 'Please enter category budget' },
            {
              validator: (_, value) => {
                if (value === undefined || value === null || Number(value) <= 0) {
                  return Promise.reject(new Error('Category budget must be greater than 0'));
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <InputNumber
            style={{ width: '100%' }}
            step={50000}
            min={0.01}
            placeholder="e.g. 500,000.00"
            formatter={amountFormatter}
            parser={amountParser}
            onKeyDown={handleAmountKeyDown}
          />
        </Form.Item>

        <Form.Item
          name="starting_balance"
          label="Starting / Carryover Balance"
          extra="Balance carried over from the previous month or manual starting amount."
          rules={[
            {
              validator: (_, value) => {
                if (value !== undefined && value !== null && Number(value) < 0) {
                  return Promise.reject(new Error('Starting balance cannot be negative'));
                }
                return Promise.resolve();
              },
            },
          ]}
        >
          <InputNumber
            style={{ width: '100%' }}
            step={50000}
            min={0}
            placeholder="0.00"
            formatter={amountFormatter}
            parser={amountParser}
            onKeyDown={handleAmountKeyDown}
          />
        </Form.Item>

        <Form.Item noStyle shouldUpdate>
          {() => {
            const mb = Number(form.getFieldValue('monthly_budget') || 0);
            const sb = Number(form.getFieldValue('starting_balance') || 0);
            const total = mb + sb;
            return (
              <div
                style={{
                  background: token.colorFillAlter,
                  padding: '10px 14px',
                  borderRadius: token.borderRadiusSM,
                  marginBottom: 16,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span style={{ fontSize: 13, color: token.colorTextSecondary }}>
                  Total Available Quota:
                </span>
                <span style={{ fontSize: 14, fontWeight: 600, color: token.colorPrimary }}>
                  {formatCurrency(total)}
                </span>
              </div>
            );
          }}
        </Form.Item>
      </Form>
    </Modal>
  );
};
