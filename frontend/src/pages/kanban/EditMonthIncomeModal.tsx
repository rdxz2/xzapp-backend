import React, { useEffect } from 'react';
import { Modal, Form, InputNumber } from 'antd';
import type { FormInstance } from 'antd';
import { amountFormatter, amountParser, handleAmountKeyDown } from '../../utils/formatters';

export interface EditMonthIncomeModalProps {
  open: boolean;
  initialIncome?: number;
  confirmLoading?: boolean;
  form?: FormInstance;
  onOk?: () => void;
  onCancel: () => void;
  onFinish: (values: { income: number }) => Promise<void> | void;
}

export const EditMonthIncomeModal: React.FC<EditMonthIncomeModalProps> = ({
  open,
  initialIncome,
  confirmLoading = false,
  form: externalForm,
  onOk,
  onCancel,
  onFinish,
}) => {
  const [internalForm] = Form.useForm();
  const form = externalForm || internalForm;

  useEffect(() => {
    if (open && initialIncome !== undefined) {
      form.setFieldsValue({ income: initialIncome });
    } else if (open) {
      form.resetFields();
    }
  }, [open, initialIncome, form]);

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
      title="Define Total Income for this Month"
      open={open}
      onCancel={handleCancel}
      onOk={handleOk}
      confirmLoading={confirmLoading}
      mask={{ closable: !confirmLoading }}
      closable={!confirmLoading}
      okText="Save"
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
          name="income"
          label="Total Income for this MOB"
          extra="Set your base income (e.g. salary, budget) for this specific month cycle."
          rules={[{ required: true, message: 'Please enter total income' }]}
        >
          <InputNumber
            style={{ width: '100%' }}
            step={100000}
            min={0}
            placeholder="e.g. 5,000,000.00"
            formatter={amountFormatter}
            parser={amountParser}
            onKeyDown={handleAmountKeyDown}
            autoFocus
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};
