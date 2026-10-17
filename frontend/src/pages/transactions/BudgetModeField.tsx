import React from 'react';
import { Form, Radio } from 'antd';
import type { BudgetMode } from '../../types';
import { BUDGET_MODE_HELP, BUDGET_MODE_LABEL } from '../../utils/budgetModes';

/** "Budget" form item of the category modals (spending categories only), with the chosen mode explained below it. */
export const BudgetModeField: React.FC = () => {
  const mode = Form.useWatch<BudgetMode | undefined>('budget_mode');
  return (
    <Form.Item name="budget_mode" label="Budget" extra={mode ? BUDGET_MODE_HELP[mode] : undefined}>
      <Radio.Group
        optionType="button"
        options={(['rollover', 'budgeted', 'flow'] as const).map((value) => ({ label: BUDGET_MODE_LABEL[value], value }))}
      />
    </Form.Item>
  );
};
