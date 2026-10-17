import React from 'react';
import { Form, Radio } from 'antd';
import type { BudgetMode } from '../../types';

const HELP: Record<BudgetMode, string> = {
  envelope: 'Give it money with Allocate rows; what is left (or overspent) carries over to next month.',
  monthly: 'Give it money with Allocate rows each month; it starts fresh every month and what is left goes back to the pool.',
  flow: 'No budget: expenses come straight out of the unallocated pool and nothing carries over.',
};

/** "Budget" form item of the category modals (spending categories only), with the chosen mode explained below it. */
export const BudgetModeField: React.FC = () => {
  const mode = Form.useWatch<BudgetMode | undefined>('budget_mode');
  return (
    <Form.Item name="budget_mode" label="Budget" extra={mode ? HELP[mode] : undefined}>
      <Radio.Group
        optionType="button"
        options={[
          { label: 'Envelope', value: 'envelope' },
          { label: 'Monthly', value: 'monthly' },
          { label: 'Flow', value: 'flow' },
        ]}
      />
    </Form.Item>
  );
};
