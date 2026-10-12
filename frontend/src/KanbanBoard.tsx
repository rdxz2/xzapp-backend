import React, { useState } from 'react';
import {
  Card,
  Typography,
  Tag,
  Button,
  Input,
  InputNumber,
  Space,
  Modal,
  DatePicker,
  Popconfirm,
  Tooltip,
  theme,
} from 'antd';
import {
  PlusOutlined,
  CheckOutlined,
  CloseOutlined,
  CopyOutlined,
  DragOutlined,
  DeleteOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Category, Transaction } from './types';

const { Text } = Typography;

interface ActiveFormState {
  categoryId: number;
  date: string;
  name: string;
  amount: number | null;
  note: string;
}

interface KanbanBoardProps {
  categories: Category[];
  dates: string[];
  onAddTransaction: (catId: number, date: string, name: string, amount: number, note: string) => Promise<void>;
  onMoveTransaction: (txId: number, targetDate: string) => Promise<void>;
  onDeleteTransaction: (txId: number) => Promise<void>;
  onAddCategoryClick: () => void;
  // Retained form buffer passed across date changes
  formBuffer: { name: string; amount: number | null; note: string };
  setFormBuffer: React.Dispatch<React.SetStateAction<{ name: string; amount: number | null; note: string }>>;
}

export const KanbanBoard: React.FC<KanbanBoardProps> = ({
  categories,
  dates,
  onAddTransaction,
  onMoveTransaction,
  onDeleteTransaction,
  onAddCategoryClick,
  formBuffer,
  setFormBuffer,
}) => {
  const { token } = theme.useToken();
  const [activeForm, setActiveForm] = useState<ActiveFormState | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Move date modal state
  const [moveModalVisible, setMoveModalVisible] = useState(false);
  const [movingTx, setMovingTx] = useState<Transaction | null>(null);
  const [targetMoveDate, setTargetMoveDate] = useState<string>('');

  const formatCurrency = (val: string | number) => {
    const num = Number(val);
    return new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    }).format(num);
  };

  const handleOpenAddForm = (categoryId: number, date: string) => {
    setActiveForm({
      categoryId,
      date,
      name: formBuffer.name,
      amount: formBuffer.amount,
      note: formBuffer.note,
    });
  };

  const handleCancelForm = () => {
    if (activeForm) {
      // Retain the last input state in the buffer
      setFormBuffer({
        name: activeForm.name,
        amount: activeForm.amount,
        note: activeForm.note,
      });
    }
    setActiveForm(null);
  };

  const handleSubmitForm = async () => {
    if (!activeForm || !activeForm.name || !activeForm.amount) return;
    setSubmitting(true);
    try {
      await onAddTransaction(
        activeForm.categoryId,
        activeForm.date,
        activeForm.name,
        activeForm.amount,
        activeForm.note
      );
      // Clear buffer on successful addition
      setFormBuffer({ name: '', amount: null, note: '' });
      setActiveForm(null);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyTransaction = (categoryId: number, tx: Transaction) => {
    const absAmount = Math.abs(Number(tx.amount));
    setFormBuffer({
      name: tx.name,
      amount: absAmount,
      note: tx.note || '',
    });
    setActiveForm({
      categoryId,
      date: tx.date,
      name: tx.name,
      amount: absAmount,
      note: tx.note || '',
    });
  };

  const handleOpenMoveModal = (tx: Transaction) => {
    setMovingTx(tx);
    setTargetMoveDate(tx.date);
    setMoveModalVisible(true);
  };

  const handleConfirmMove = async () => {
    if (movingTx && targetMoveDate) {
      await onMoveTransaction(movingTx.id, targetMoveDate);
      setMoveModalVisible(false);
      setMovingTx(null);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        gap: 16,
        overflowX: 'auto',
        paddingBottom: 24,
        alignItems: 'flex-start',
      }}
    >
      {categories.map((category) => {
        const isIncome = category.category_type === 'income';

        // Group transactions by date
        const txByDate: { [dateStr: string]: Transaction[] } = {};
        category.transactions.forEach((tx) => {
          if (!txByDate[tx.date]) {
            txByDate[tx.date] = [];
          }
          txByDate[tx.date].push(tx);
        });

        return (
          <Card
            key={category.id}
            style={{
              width: 360,
              minWidth: 360,
              display: 'flex',
              flexDirection: 'column',
              maxHeight: 'calc(100vh - 210px)',
            }}
            styles={{
              body: {
                overflowY: 'auto',
                padding: 12,
                flex: 1,
              },
            }}
            title={
              <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', alignItems: 'center' }}>
                <Space>
                  <Text strong>{category.name}</Text>
                  <Tag color={isIncome ? 'success' : 'error'}>
                    {isIncome ? 'Income' : 'Expense'}
                  </Tag>
                </Space>
                <Text
                  strong
                  style={{
                    color: isIncome ? token.colorSuccess : token.colorError,
                  }}
                >
                  {formatCurrency(category.total)}
                </Text>
              </div>
            }
          >
            {/* List of dates for this MOB period */}
            <Space direction="vertical" size={10} style={{ width: '100%' }}>
              {dates.map((dStr) => {
                const dateTxs = txByDate[dStr] || [];
                const isFormActive =
                  activeForm &&
                  activeForm.categoryId === category.id &&
                  activeForm.date === dStr;

                return (
                  <Card
                    key={dStr}
                    size="small"
                    style={{
                      background: token.colorBgContainerDisabled,
                      borderColor: token.colorBorderSecondary,
                    }}
                    styles={{
                      body: { padding: '8px 10px' },
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: dateTxs.length > 0 || isFormActive ? 8 : 0,
                      }}
                    >
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        {dayjs(dStr).format('ddd, YYYY-MM-DD')}
                      </Text>

                      {!isFormActive && (
                        <Button
                          type="text"
                          size="small"
                          icon={<PlusOutlined />}
                          onClick={() => handleOpenAddForm(category.id, dStr)}
                        />
                      )}
                    </div>

                    {/* Existing transactions for this date */}
                    {dateTxs.map((tx) => (
                      <Card
                        key={tx.id}
                        size="small"
                        style={{
                          marginBottom: 6,
                          background: token.colorBgContainer,
                          border: `1px solid ${token.colorBorderSecondary}`,
                        }}
                        styles={{ body: { padding: 8 } }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <div>
                            <Text strong style={{ fontSize: 13 }}>
                              {tx.name}
                            </Text>
                            {tx.note && (
                              <div>
                                <Text type="secondary" style={{ fontSize: 11 }}>
                                  {tx.note}
                                </Text>
                              </div>
                            )}
                          </div>
                          <Text
                            strong
                            style={{
                              color: isIncome ? token.colorSuccess : token.colorError,
                              fontSize: 13,
                            }}
                          >
                            {formatCurrency(tx.amount)}
                          </Text>
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'flex-end',
                            gap: 4,
                            marginTop: 4,
                          }}
                        >
                          <Tooltip title="Copy transaction">
                            <Button
                              type="text"
                              size="small"
                              icon={<CopyOutlined style={{ fontSize: 12 }} />}
                              onClick={() => handleCopyTransaction(category.id, tx)}
                            />
                          </Tooltip>
                          <Tooltip title="Move date">
                            <Button
                              type="text"
                              size="small"
                              icon={<DragOutlined style={{ fontSize: 12 }} />}
                              onClick={() => handleOpenMoveModal(tx)}
                            />
                          </Tooltip>
                          <Popconfirm
                            title="Delete transaction?"
                            onConfirm={() => onDeleteTransaction(tx.id)}
                            okText="Yes"
                            cancelText="No"
                          >
                            <Tooltip title="Delete">
                              <Button
                                type="text"
                                danger
                                size="small"
                                icon={<DeleteOutlined style={{ fontSize: 12 }} />}
                              />
                            </Tooltip>
                          </Popconfirm>
                        </div>
                      </Card>
                    ))}

                    {/* In-place Input Card when '+' clicked */}
                    {isFormActive && (
                      <Card
                        size="small"
                        style={{
                          borderColor: token.colorPrimary,
                          background: token.colorBgContainer,
                        }}
                        styles={{ body: { padding: 8 } }}
                      >
                        <Space direction="vertical" size={8} style={{ width: '100%' }}>
                          <Input
                            size="small"
                            value={activeForm.date}
                            disabled
                            prefix={<Text type="secondary" style={{ fontSize: 11 }}>Date:</Text>}
                          />
                          <Input
                            size="small"
                            placeholder="Name (e.g. Dairy Queen)"
                            value={activeForm.name}
                            onChange={(e) => {
                              const val = e.target.value;
                              setActiveForm((prev) => (prev ? { ...prev, name: val } : null));
                              setFormBuffer((prev) => ({ ...prev, name: val }));
                            }}
                            autoFocus
                          />
                          <InputNumber
                            size="small"
                            placeholder="Amount (always positive)"
                            style={{ width: '100%' }}
                            min={0}
                            step={1000}
                            value={activeForm.amount}
                            onChange={(val) => {
                              setActiveForm((prev) => (prev ? { ...prev, amount: val } : null));
                              setFormBuffer((prev) => ({ ...prev, amount: val }));
                            }}
                          />
                          <Input
                            size="small"
                            placeholder="Note (optional)"
                            value={activeForm.note}
                            onChange={(e) => {
                              const val = e.target.value;
                              setActiveForm((prev) => (prev ? { ...prev, note: val } : null));
                              setFormBuffer((prev) => ({ ...prev, note: val }));
                            }}
                          />
                          <Space style={{ justifyContent: 'flex-end', width: '100%' }}>
                            <Button
                              size="small"
                              icon={<CloseOutlined />}
                              onClick={handleCancelForm}
                            >
                              Cancel
                            </Button>
                            <Button
                              type="primary"
                              size="small"
                              icon={<CheckOutlined />}
                              loading={submitting}
                              disabled={!activeForm.name || !activeForm.amount}
                              onClick={handleSubmitForm}
                            >
                              Confirm
                            </Button>
                          </Space>
                        </Space>
                      </Card>
                    )}
                  </Card>
                );
              })}
            </Space>
          </Card>
        );
      })}

      {/* Add Category Card / Button on the most right side */}
      <Button
        type="dashed"
        style={{
          minWidth: 200,
          height: 120,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        onClick={onAddCategoryClick}
        icon={<PlusOutlined />}
      >
        Add Category
      </Button>

      {/* Modal to move transaction date */}
      <Modal
        title="Move Transaction Date"
        open={moveModalVisible}
        onOk={handleConfirmMove}
        onCancel={() => {
          setMoveModalVisible(false);
          setMovingTx(null);
        }}
        okText="Move"
      >
        {movingTx && (
          <Space direction="vertical" style={{ width: '100%', marginTop: 12 }}>
            <Text>
              Move <strong>{movingTx.name}</strong> ({formatCurrency(movingTx.amount)}) to:
            </Text>
            <DatePicker
              style={{ width: '100%' }}
              value={targetMoveDate ? dayjs(targetMoveDate) : null}
              onChange={(d) => {
                if (d) setTargetMoveDate(d.format('YYYY-MM-DD'));
              }}
            />
          </Space>
        )}
      </Modal>
    </div>
  );
};
