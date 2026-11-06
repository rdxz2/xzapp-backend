import React from 'react';
import { Tag, Tooltip } from 'antd';

/** Shown after the name of an allocation row (positive row of a spending category), table and mobile list */
export const AllocationTag: React.FC = () => (
  <Tooltip title="Allocation: money moved from the income pool into this category, not new income">
    <Tag color="blue" style={{ marginInlineStart: 6, marginInlineEnd: 0, fontSize: 11, lineHeight: '16px', paddingInline: 5 }}>
      Allocation
    </Tag>
  </Tooltip>
);
