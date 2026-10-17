import React from 'react';
import { Tag, Tooltip } from 'antd';
import type { BudgetMode } from '../../../types';
import { BUDGET_MODE_HELP, BUDGET_MODE_LABEL } from '../../../utils/budgetModes';

/** Budget mode of a spending category as a small neutral tag, explained on hover (Category Overview) */
export const BudgetModeBadge: React.FC<{ mode: BudgetMode }> = ({ mode }) => (
  <Tooltip title={BUDGET_MODE_HELP[mode]}>
    <Tag style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '16px', paddingInline: 5, cursor: 'help', flexShrink: 0 }}>
      {BUDGET_MODE_LABEL[mode]}
    </Tag>
  </Tooltip>
);
