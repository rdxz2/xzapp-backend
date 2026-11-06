import React from 'react';
import { Alert, Button, Typography } from 'antd';
import { AuditOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { BoardMobData } from '../../types';
import { currentMob, monthLabel } from '../../utils/transactionsLocation';

const { Text } = Typography;

/**
 * Above the table of a month that has ended: a prompt to review it while it is not reviewed (with the number of
 * planned rows still unpaid), else a quiet line with the review date and a link to reopen the review.
 * Nothing for the current or a future month.
 */
export const MonthReviewBanner: React.FC<{ boardMobData: BoardMobData; onOpen: () => void }> = ({
  boardMobData,
  onOpen,
}) => {
  if (boardMobData.mob >= currentMob()) return null;
  if (boardMobData.reviewed_at) {
    return (
      <div style={{ marginBottom: 8 }}>
        <Text type="secondary" style={{ fontSize: 12 }}>
          Reviewed on {dayjs(boardMobData.reviewed_at).format('D MMM YYYY')} ·{' '}
        </Text>
        <Button type="link" size="small" style={{ padding: 0, fontSize: 12 }} onClick={onOpen}>
          Open review
        </Button>
      </div>
    );
  }
  const unpaid = boardMobData.categories.reduce(
    (count, c) => count + c.transactions.filter((tx) => tx.is_paid === false).length,
    0,
  );
  return (
    <Alert
      type="info"
      showIcon
      icon={<AuditOutlined />}
      style={{ marginBottom: 12 }}
      title={
        `${monthLabel(boardMobData.mob)} has ended. Review it to compare plan and actual` +
        (unpaid > 0 ? ` and settle ${unpaid} planned ${unpaid === 1 ? 'row' : 'rows'} still unpaid.` : '.')
      }
      action={
        <Button size="small" type="primary" onClick={onOpen}>
          Review month
        </Button>
      }
    />
  );
};
