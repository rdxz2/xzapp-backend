import React, { useEffect } from 'react';
import { Modal, Form, Input, InputNumber, Button, Popconfirm } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import type { FormInstance } from 'antd';
import type { Board } from '../../types';
import { amountFormatter, amountParser, handleAmountKeyDown } from '../../utils/formatters';
import type { BoardFormValues } from './CreateBoardModal';

export interface EditBoardModalProps {
  open: boolean;
  initialData?: Board | null;
  form?: FormInstance;
  confirmLoading?: boolean;
  deleteLoading?: boolean;
  onOk?: () => void;
  onCancel: () => void;
  onFinish: (values: BoardFormValues) => Promise<void> | void;
  onDelete?: () => Promise<void> | void;
}

export const EditBoardModal: React.FC<EditBoardModalProps> = ({
  open,
  initialData,
  form: externalForm,
  confirmLoading = false,
  deleteLoading = false,
  onOk,
  onCancel,
  onFinish,
  onDelete,
}) => {
  const [internalForm] = Form.useForm();
  const form = externalForm || internalForm;

  useEffect(() => {
    if (open && initialData) {
      form.setFieldsValue({
        name: initialData.name,
        income: initialData.income ? parseFloat(initialData.income) : 0,
        monthly_budget: initialData.monthly_budget ? parseFloat(initialData.monthly_budget) : 0,
      });
    } else if (open) {
      form.resetFields();
    }
  }, [open, initialData, form]);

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
      title="Edit Board"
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
              title="Delete board?"
              description="All months, categories, and transactions in this board will be permanently deleted."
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
                Delete Board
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
          label="Board Name"
          rules={[{ required: true, message: 'Please enter board name' }]}
        >
          <Input placeholder="e.g. Monthly Budget, Jajan Bulanan" autoFocus />
        </Form.Item>

        <Form.Item
          name="income"
          label="Default Monthly Income"
          extra="Default base income applied to newly generated MOBs in this board."
        >
          <InputNumber
            style={{ width: '100%' }}
            step={100000}
            min={0}
            placeholder="e.g. 5,000,000.00"
            formatter={amountFormatter}
            parser={amountParser}
            onKeyDown={handleAmountKeyDown}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};
