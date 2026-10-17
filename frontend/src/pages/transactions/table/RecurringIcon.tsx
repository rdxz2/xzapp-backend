import React from 'react';
import { Tooltip, theme } from 'antd';
import { SyncOutlined } from '@ant-design/icons';

/** Shown after the name of a recurring row (table and mobile list) */
export const RecurringIcon: React.FC = () => {
  const { token } = theme.useToken();
  return (
    <Tooltip title="Recurring: copied into next month as an unpaid row">
      <SyncOutlined aria-label="Recurring" style={{ color: token.colorTextTertiary, fontSize: 12, marginLeft: 6 }} />
    </Tooltip>
  );
};
