import React, { useEffect, useState } from 'react';
import { Button, Card, Empty, Result, Space, Spin, Typography, theme } from 'antd';
import { AuditOutlined, CheckOutlined, ReloadOutlined, RightOutlined } from '@ant-design/icons';
import type { AttentionData, AttentionRow, AttentionRows } from '../types';
import { getAttention, updateTransaction } from '../api';
import { HumanAmount } from '../components/HumanAmount';
import { useFeedback } from '../hooks/useFeedback';
import { CategoryLabel } from './transactions/table/CategoryLabel';
import { RecurringIcon } from './transactions/table/RecurringIcon';
import { BudgetModeBadge } from './transactions/table/BudgetModeBadge';
import { monthLabel } from '../utils/transactionsLocation';

const { Text, Title } = Typography;

interface AttentionProps {
  /** Opens a board's month on Monthly Transactions, with its review when `review` is set */
  onOpenMonth: (boardId: number, mob: string, review?: boolean) => void;
  /** Something was settled here (refreshes the sidebar count) */
  onChanged: () => void;
}

/**
 * Needs-attention inbox across every board: months to review, planned rows whose date has passed (mark them paid
 * or open their month), categories over budget and pools below zero in the current month, and planned rows due in
 * the next 7 days. Read only except "Mark paid"; nothing here creates a month.
 */
export const Attention: React.FC<AttentionProps> = ({ onOpenMonth, onChanged }) => {
  const message = useFeedback();
  const { token } = theme.useToken();
  const [data, setData] = useState<AttentionData | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [fetchedKey, setFetchedKey] = useState<number | null>(null);
  const [paying, setPaying] = useState<number[]>([]);
  const loading = fetchedKey !== refreshKey;

  useEffect(() => {
    let ignore = false;
    getAttention()
      .then((res) => {
        if (!ignore) setData(res);
      })
      .catch((err: unknown) => {
        console.error(err);
        if (!ignore) message.error('Failed to load what needs attention');
      })
      .finally(() => {
        if (!ignore) setFetchedKey(refreshKey);
      });
    return () => {
      ignore = true;
    };
  }, [refreshKey, message]);

  const refresh = () => {
    setRefreshKey((k) => k + 1);
    onChanged();
  };

  const markPaid = async (rows: AttentionRow[]) => {
    const ids = rows.map((r) => r.id);
    setPaying((prev) => [...prev, ...ids]);
    const results = await Promise.allSettled(ids.map((id) => updateTransaction(id, { is_paid: true })));
    const done = results.filter((r) => r.status === 'fulfilled').length;
    if (done < ids.length) message.error('Failed to mark some rows paid');
    if (done > 0) message.success(`${done} ${done === 1 ? 'row' : 'rows'} marked paid`);
    setPaying((prev) => prev.filter((id) => !ids.includes(id)));
    refresh();
  };

  const openButton = (boardId: number, mob: string, review = false) => (
    <Button
      size="small"
      type={review ? 'primary' : 'default'}
      icon={review ? <AuditOutlined /> : <RightOutlined />}
      onClick={() => onOpenMonth(boardId, mob, review)}
    >
      {review ? 'Review' : 'Open'}
    </Button>
  );

  const line = (key: React.Key, content: React.ReactNode, actions: React.ReactNode, index: number) => (
    <div
      key={key}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        flexWrap: 'wrap',
        padding: '8px 0',
        borderTop: index === 0 ? undefined : `1px solid ${token.colorBorderSecondary}`,
      }}
    >
      <div style={{ flex: '1 1 240px', minWidth: 0 }}>{content}</div>
      <Space size={8}>{actions}</Space>
    </div>
  );

  const rowList = (rows: AttentionRows) => (
    <>
      {rows.items.map((row, i) =>
        line(
          row.id,
          <>
            <Text strong>{row.name}</Text>
            {row.is_recurring && <RecurringIcon />}{' '}
            <HumanAmount value={row.amount} alwaysFull />
            <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
              {row.date} · <CategoryLabel category={{ name: row.category_name, color: row.category_color, is_income: row.category_is_income }} /> ·{' '}
              {row.board_name}
            </Text>
          </>,
          <>
            <Button
              size="small"
              icon={<CheckOutlined />}
              loading={paying.includes(row.id)}
              onClick={() => void markPaid([row])}
            >
              Mark paid
            </Button>
            {openButton(row.board_id, row.mob)}
          </>,
          i,
        ),
      )}
      {rows.total > rows.items.length && (
        <Text type="secondary" style={{ fontSize: 12 }}>
          and {rows.total - rows.items.length} more
        </Text>
      )}
    </>
  );

  const section = (title: string, count: number, body: React.ReactNode, extra?: React.ReactNode) =>
    count > 0 && (
      <Card size="small" title={`${title} (${count})`} extra={extra} styles={{ body: { paddingBlock: 4 } }}>
        {body}
      </Card>
    );

  if (loading && !data) {
    return (
      <div style={{ textAlign: 'center', padding: 50 }}>
        <Spin size="large" />
      </div>
    );
  }
  if (!data) {
    return <Empty description="Couldn't load what needs attention" />;
  }

  const nothing = data.count === 0 && data.due_soon.total === 0;

  return (
    <Space vertical size={16} style={{ width: '100%', maxWidth: 960 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div>
          <Title level={4} style={{ margin: 0 }}>
            Needs attention
          </Title>
          <Text type="secondary">What to settle across your boards, as of {data.today}.</Text>
        </div>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={refresh} aria-label="Refresh" />
      </div>

      {nothing && <Result status="success" title="All caught up" subTitle="Nothing needs your attention right now." />}

      {section(
        'Months to review',
        data.unreviewed.length,
        data.unreviewed.map((m, i) =>
          line(
            `${m.board_id}:${m.mob}`,
            <>
              <Text strong>{monthLabel(m.mob)}</Text> <Text type="secondary">· {m.board_name}</Text>
              <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                {m.unpaid_count > 0
                  ? `${m.unpaid_count} planned ${m.unpaid_count === 1 ? 'row' : 'rows'} still unpaid`
                  : 'Every row is settled; compare plan and actual, then close the month'}
              </Text>
            </>,
            openButton(m.board_id, m.mob, true),
            i,
          ),
        ),
      )}

      {section(
        'Planned rows past their date',
        data.overdue.total,
        rowList(data.overdue),
        data.overdue.items.length > 1 && (
          <Button
            size="small"
            type="link"
            disabled={paying.length > 0}
            onClick={() => void markPaid(data.overdue.items)}
          >
            Mark all {data.overdue.items.length} paid
          </Button>
        ),
      )}

      {section(
        'Over budget this month',
        data.over_budget.length,
        data.over_budget.map((c, i) =>
          line(
            `${c.board_id}:${c.category_id}`,
            <>
              <Space size={6}>
                <CategoryLabel category={{ name: c.category_name, color: c.category_color, is_income: false }} />
                <BudgetModeBadge mode={c.budget_mode} />
              </Space>
              <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                {c.board_name} · <HumanAmount value={c.remaining} style={{ fontSize: 12 }} /> left (planned rows included)
              </Text>
            </>,
            openButton(c.board_id, c.mob),
            i,
          ),
        ),
      )}

      {section(
        'Unallocated below zero',
        data.negative_pool.length,
        data.negative_pool.map((p, i) =>
          line(
            p.board_id,
            <>
              <Text strong>{p.board_name}</Text> <Text type="secondary">· {monthLabel(p.mob)}</Text>
              <Text type="secondary" style={{ fontSize: 12, display: 'block' }}>
                <HumanAmount value={p.unallocated} style={{ fontSize: 12 }} /> unallocated: more is allocated or spent
                than the pool holds
              </Text>
            </>,
            openButton(p.board_id, p.mob),
            i,
          ),
        ),
      )}

      {section('Coming up in the next 7 days', data.due_soon.total, rowList(data.due_soon))}
    </Space>
  );
};

export default Attention;
