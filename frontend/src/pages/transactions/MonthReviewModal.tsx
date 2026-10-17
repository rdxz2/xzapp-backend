import React, { useMemo, useState } from 'react';
import { Alert, Button, Divider, Modal, Popconfirm, Space, Table, Typography, theme } from 'antd';
import type { TableColumnsType } from 'antd';
import { CheckCircleOutlined, CheckOutlined, DeleteOutlined, RightOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { BoardMobData, Category, ResolveUnpaidAction } from '../../types';
import { markMobReviewed, resolveUnpaid } from '../../api';
import { HumanAmount } from '../../components/HumanAmount';
import type { FeedbackApi } from '../../hooks/useFeedback';
import { BudgetModeBadge } from './table/BudgetModeBadge';
import { CategoryLabel } from './table/CategoryLabel';
import { RecurringIcon } from './table/RecurringIcon';
import { isFlow, summarizeCategory, summarizePoolOutflow } from './table/categorySummary';
import { flattenRows, type TableRow } from './table/rows';
import { monthLabel, nextMob } from '../../utils/transactionsLocation';

const { Text, Title } = Typography;

// "row" / "3 rows"
const rowsLabel = (count: number) => `${count} ${count === 1 ? 'row' : 'rows'}`;

/** Rows a new month already gets from this month's plan (income, allocations and recurring rows): not moved */
const isPlanRow = (row: TableRow) => row.values.is_recurring || Number(row.tx.amount) > 0;

interface CategoryResult {
  category: Category;
  /** Rollover / budgeted: carry-over + allocations (all rows); flow: null (no budget) */
  funds: number | null;
  spentPaid: number;
  spentAll: number;
  /** Rollover / budgeted: funds - all expenses; flow: null */
  remaining: number | null;
}

interface MonthReviewModalProps {
  open: boolean;
  boardMobData: BoardMobData;
  message: FeedbackApi;
  onClose: () => void;
  /** Called after rows were settled or the review state changed (reloads the month) */
  onChanged: () => Promise<void>;
}

/**
 * Month-end review of the month on screen: income and spending against the plan, each spending category's
 * budget against what was spent (biggest overspend first), the planned rows still unpaid with actions to mark
 * them paid, delete them or move one-off rows into the next month, and "Mark as reviewed" to close the month.
 */
export const MonthReviewModal: React.FC<MonthReviewModalProps> = ({ open, boardMobData, message, onClose, onChanged }) => {
  const { token } = theme.useToken();
  const { stats, mob } = boardMobData;
  const [selectedIds, setSelectedIds] = useState<number[] | null>(null);
  const [busy, setBusy] = useState<ResolveUnpaidAction | 'review' | null>(null);

  const unpaidRows = useMemo(
    () => flattenRows(boardMobData).filter((r) => !r.values.is_paid).sort((a, b) => a.tx.date.localeCompare(b.tx.date)),
    [boardMobData],
  );
  // Every unpaid row is selected until the user changes the selection
  const selected = unpaidRows.filter((r) => (selectedIds ?? unpaidRows.map((u) => u.key)).includes(r.key));
  const movable = selected.filter((r) => !isPlanRow(r));

  const results = useMemo<CategoryResult[]>(() => {
    const pool = summarizePoolOutflow(boardMobData.categories);
    return boardMobData.categories
      .filter((c) => !c.is_income)
      .map((category) => {
        const summary = summarizeCategory(category, pool);
        const flow = isFlow(category);
        return {
          category,
          funds: flow ? null : summary.funds,
          spentPaid: summary.spent.paid,
          spentAll: summary.spent.all,
          remaining: flow ? null : summary.remaining.all,
        };
      })
      .filter((r) => r.spentAll > 0 || (r.funds ?? 0) !== 0);
  }, [boardMobData.categories]);
  const overspent = results
    .filter((r) => r.remaining !== null && r.remaining < 0)
    .sort((a, b) => (a.remaining ?? 0) - (b.remaining ?? 0));
  const biggestSpend = [...results].sort((a, b) => b.spentAll - a.spentAll)[0];

  const resolve = async (action: ResolveUnpaidAction, rows: TableRow[]) => {
    if (rows.length === 0) return;
    setBusy(action);
    try {
      const res = await resolveUnpaid(boardMobData.mob_id, rows.map((r) => r.key), action);
      const what = rowsLabel(res.count);
      message.success(
        action === 'pay'
          ? `${what} marked paid`
          : action === 'delete'
            ? `${what} deleted`
            : `${what} moved to ${monthLabel(res.target_mob ?? nextMob(mob))}`,
      );
      setSelectedIds(null);
      await onChanged();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update the planned rows');
    } finally {
      setBusy(null);
    }
  };

  const setReviewed = async (reviewed: boolean) => {
    setBusy('review');
    try {
      await markMobReviewed(boardMobData.mob_id, reviewed);
      message.success(reviewed ? `${monthLabel(mob)} marked as reviewed` : `${monthLabel(mob)} reopened`);
      await onChanged();
      if (reviewed) onClose();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to save the review');
    } finally {
      setBusy(null);
    }
  };

  const figure = (label: string, paid: number, planned: number) => (
    <div style={{ flex: '1 1 140px', minWidth: 0 }}>
      <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
        {label}
      </Text>
      <HumanAmount value={paid} strong style={{ fontSize: 16 }} />
      <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
        planned <HumanAmount value={planned} style={{ fontSize: 12 }} />
      </Text>
    </div>
  );

  const categoryColumns: TableColumnsType<CategoryResult> = [
    {
      key: 'category',
      title: 'Category',
      render: (_, r) => (
        <Space size={6}>
          <CategoryLabel category={r.category} />
          <BudgetModeBadge mode={r.category.budget_mode} />
        </Space>
      ),
    },
    {
      key: 'funds',
      title: 'Budget',
      align: 'right',
      render: (_, r) => (r.funds === null ? <Text type="secondary">—</Text> : <HumanAmount value={r.funds} />),
    },
    {
      key: 'spent',
      title: 'Spent',
      align: 'right',
      render: (_, r) => (
        <>
          <HumanAmount value={-r.spentPaid} />
          {r.spentAll !== r.spentPaid && (
            <HumanAmount value={-r.spentAll} prefix=" (" suffix=")" style={{ opacity: 0.5 }} />
          )}
        </>
      ),
    },
    {
      key: 'remaining',
      title: 'Left',
      align: 'right',
      render: (_, r) => (r.remaining === null ? <Text type="secondary">—</Text> : <HumanAmount value={r.remaining} />),
    },
  ];

  const unpaidColumns: TableColumnsType<TableRow> = [
    { key: 'date', title: 'Date', width: 104, render: (_, r) => r.tx.date },
    { key: 'category', title: 'Category', render: (_, r) => <CategoryLabel category={r.category} /> },
    {
      key: 'name',
      title: 'Name',
      render: (_, r) => (
        <>
          {r.tx.name}
          {r.values.is_recurring && <RecurringIcon />}
        </>
      ),
    },
    { key: 'amount', title: 'Amount', align: 'right', render: (_, r) => <HumanAmount value={r.tx.amount} alwaysFull /> },
  ];

  return (
    <Modal
      title={`Review ${monthLabel(mob)}`}
      open={open}
      onCancel={() => {
        if (!busy) onClose();
      }}
      width={760}
      destroyOnHidden
      afterClose={() => setSelectedIds(null)}
      footer={
        boardMobData.reviewed_at ? (
          <Space wrap style={{ justifyContent: 'flex-end' }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              Reviewed on {dayjs(boardMobData.reviewed_at).format('D MMM YYYY')}
            </Text>
            <Button loading={busy === 'review'} disabled={!!busy && busy !== 'review'} onClick={() => void setReviewed(false)}>
              Reopen
            </Button>
            <Button type="primary" onClick={onClose}>
              Close
            </Button>
          </Space>
        ) : (
          <Space wrap style={{ justifyContent: 'flex-end' }}>
            <Button disabled={!!busy} onClick={onClose}>
              Later
            </Button>
            <Button
              type="primary"
              icon={<CheckCircleOutlined />}
              loading={busy === 'review'}
              disabled={!!busy && busy !== 'review'}
              onClick={() => void setReviewed(true)}
            >
              Mark as reviewed
            </Button>
          </Space>
        )
      }
    >
      <Space vertical size={16} style={{ width: '100%' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
          {figure('Income', Number(stats.total_income), Number(stats.expected_income))}
          {figure('Expenses', Number(stats.total_expenses), Number(stats.expected_expenses))}
          {figure('Net', Number(stats.net_change), Number(stats.expected_net_change))}
          <div style={{ flex: '1 1 140px', minWidth: 0 }}>
            <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
              Unallocated at month end
            </Text>
            <HumanAmount value={stats.unallocated} strong style={{ fontSize: 16 }} />
          </div>
        </div>

        {overspent.length > 0 ? (
          <Alert
            type="warning"
            showIcon
            title={
              <>
                Biggest overspend: <CategoryLabel category={overspent[0].category} />{' '}
                <HumanAmount value={overspent[0].remaining ?? 0} />
                {overspent.length > 1 && ` (+${overspent.length - 1} more over budget)`}
              </>
            }
          />
        ) : (
          results.some((r) => r.funds !== null) && (
            <Alert type="success" showIcon title="Every budgeted category stayed within its funds." />
          )
        )}

        {results.length > 0 && (
          <div>
            <Title level={5} style={{ marginTop: 0 }}>
              Plan vs. actual
            </Title>
            <Table<CategoryResult>
              size="small"
              rowKey={(r) => r.category.id}
              columns={categoryColumns}
              dataSource={[...overspent, ...results.filter((r) => !overspent.includes(r))]}
              pagination={false}
              scroll={{ x: 520 }}
            />
            {biggestSpend && biggestSpend.spentAll > 0 && (
              <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>
                Most spent: {biggestSpend.category.name} (
                <HumanAmount value={-biggestSpend.spentAll} style={{ fontSize: 12 }} />
                ). Bracketed amounts include planned rows.
              </Text>
            )}
          </div>
        )}

        <Divider style={{ margin: 0 }} />

        <div>
          <Title level={5} style={{ marginTop: 0 }}>
            Planned rows still unpaid ({unpaidRows.length})
          </Title>
          {unpaidRows.length === 0 ? (
            <Text type="secondary">
              <CheckOutlined style={{ color: token.colorSuccess }} /> Every row of this month is settled.
            </Text>
          ) : (
            <Space vertical size={8} style={{ width: '100%' }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Mark them paid if they happened, delete them if they didn't, or move one-off rows to{' '}
                {monthLabel(nextMob(mob))}. Recurring rows, income and allocations are already part of next
                month's plan, so they are not moved.
              </Text>
              <Table<TableRow>
                size="small"
                rowKey={(r) => r.key}
                columns={unpaidColumns}
                dataSource={unpaidRows}
                pagination={false}
                scroll={{ x: 520, y: 240 }}
                rowSelection={{
                  selectedRowKeys: selected.map((r) => r.key),
                  onChange: (keys) => setSelectedIds(keys.map(Number)),
                }}
              />
              <Space wrap>
                <Button
                  icon={<CheckOutlined />}
                  disabled={selected.length === 0 || (!!busy && busy !== 'pay')}
                  loading={busy === 'pay'}
                  onClick={() => void resolve('pay', selected)}
                >
                  Mark {rowsLabel(selected.length)} paid
                </Button>
                <Button
                  icon={<RightOutlined />}
                  disabled={movable.length === 0 || (!!busy && busy !== 'move')}
                  loading={busy === 'move'}
                  onClick={() => void resolve('move', movable)}
                >
                  Move {rowsLabel(movable.length)} to {monthLabel(nextMob(mob))}
                </Button>
                <Popconfirm
                  title={`Delete ${rowsLabel(selected.length)}?`}
                  okText="Delete"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => resolve('delete', selected)}
                  disabled={selected.length === 0 || !!busy}
                >
                  <Button
                    danger
                    icon={<DeleteOutlined />}
                    disabled={selected.length === 0 || (!!busy && busy !== 'delete')}
                    loading={busy === 'delete'}
                  >
                    Delete {rowsLabel(selected.length)}
                  </Button>
                </Popconfirm>
              </Space>
            </Space>
          )}
        </div>
      </Space>
    </Modal>
  );
};
