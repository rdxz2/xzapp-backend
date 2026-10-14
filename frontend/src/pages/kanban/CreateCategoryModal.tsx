import React, { useEffect } from 'react';
import { Modal, Form, Input, InputNumber, theme } from 'antd';
import type { FormInstance } from 'antd';
import { HumanAmount } from '../../components/HumanAmount';
import { amountFormatter, amountParser, handleAmountKeyDown } from './formatters';
import type { CategoryFormValues } from './EditCategoryModal';

export interface CreateCategoryModalProps {
  open: boolean;
  confirmLoading?: boolean;
  unallocatedIncome?: number;
  form?: FormInstance;
  onOk?: () => void;
  onCancel: () => void;
  onFinish: (values: CategoryFormValues) => Promise<void> | void;
}

export const CreateCategoryModal: React.FC<CreateCategoryModalProps> = ({
  open,
  confirmLoading = false,
  unallocatedIncome,
  form: externalForm,
  onOk,
  onCancel,
  onFinish,
}) => {
  const [internalForm] = Form.useForm();
  const form = externalForm || internalForm;
  const { token } = theme.useToken();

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
      title="Create Category"
      open={open}
      onCancel={handleCancel}
      onOk={handleOk}
      confirmLoading={confirmLoading}
      maskClosable={!confirmLoading}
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
          label="Category Name"
          rules={[{ required: true, message: 'Please enter category name' }]}
        >
          <Input placeholder="e.g. Food, Groceries, Snacking, Bills" autoFocus />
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
            ) : undefined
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
      </Form>
    </Modal>
  );
};
