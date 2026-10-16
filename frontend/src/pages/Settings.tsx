import { useState } from 'react';
import { Card, Typography, InputNumber, Space, Form, Spin, theme } from 'antd';
import type { GlobalToken } from 'antd/es/theme/interface';
import { useSettings } from '../hooks/useSettings';
import type { AppSettings } from '../hooks/useSettings';
import { useFeedback } from '../hooks/useFeedback';
import { getExpenseShadeColor, getIncomeShadeColor } from '../utils/expenseShade';
import { amountFormatter, amountParser, formatTransactionAmount, handleAmountKeyDown } from '../utils/formatters';

const { Title, Text } = Typography;

/** One configurable shading range (expense or income) */
interface ShadingRange {
  minKey: 'expenseShadeMin' | 'incomeShadeMin';
  maxKey: 'expenseShadeMax' | 'incomeShadeMax';
  /** Signed preview amount for an absolute value (expenses are negative) */
  toAmount: (abs: number) => number;
  getColor: (amount: number, settings: AppSettings, token: GlobalToken) => string;
}

const EXPENSE_RANGE: ShadingRange = {
  minKey: 'expenseShadeMin',
  maxKey: 'expenseShadeMax',
  toAmount: (abs) => -abs,
  getColor: getExpenseShadeColor,
};

const INCOME_RANGE: ShadingRange = {
  minKey: 'incomeShadeMin',
  maxKey: 'incomeShadeMax',
  toAmount: (abs) => abs,
  getColor: getIncomeShadeColor,
};

/** Sample amounts spread around the configured range for the live preview */
const previewAmounts = (min: number, max: number): number[] => {
  const span = max - min;
  const below = min > 0 ? [Math.round(min / 2)] : [];
  return [...below, min, min + span * 0.25, min + span * 0.5, min + span * 0.75, max];
};

const ShadingForm: React.FC<{ range: ShadingRange }> = ({ range }) => {
  const { minKey, maxKey } = range;
  const { token } = theme.useToken();
  const message = useFeedback();
  const { settings, updateSettings } = useSettings();
  const [draftMin, setDraftMin] = useState(settings[minKey]);
  const [draftMax, setDraftMax] = useState(settings[maxKey]);
  // Only this range comes from the draft; the other range keeps its saved values
  const draft: AppSettings = { ...settings, [minKey]: draftMin, [maxKey]: draftMax };

  const isValid = draftMin >= 0 && draftMax > draftMin;

  // Saves when an input loses focus or Enter is pressed, if the values are valid and changed
  const commit = async () => {
    if (!isValid) return;
    if (draftMin === settings[minKey] && draftMax === settings[maxKey]) {
      return;
    }
    if (await updateSettings(draft)) {
      message.success('Settings saved');
    }
  };

  const inputProps = {
    style: { width: 200 },
    min: 0,
    step: 100000,
    formatter: amountFormatter,
    parser: amountParser,
    onKeyDown: handleAmountKeyDown,
    onBlur: commit,
    onPressEnter: commit,
  };

  return (
    <Form layout="vertical">
      <Space wrap size={16} align="start">
        <Form.Item label="Minimum amount" style={{ marginBottom: 12 }}>
          <InputNumber {...inputProps} value={draftMin} onChange={(v) => setDraftMin(Number(v ?? 0))} />
        </Form.Item>
        <Form.Item
          label="Maximum amount"
          style={{ marginBottom: 12 }}
          validateStatus={isValid ? undefined : 'error'}
          help={isValid ? undefined : 'Maximum must be greater than minimum'}
        >
          <InputNumber {...inputProps} value={draftMax} onChange={(v) => setDraftMax(Number(v ?? 0))} />
        </Form.Item>
      </Space>

      {isValid && (
        <div>
          <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
            Preview
          </Text>
          <Space wrap size={[16, 4]}>
            {previewAmounts(draftMin, draftMax).map((abs) => {
              const amount = range.toAmount(abs);
              return (
                <Text key={abs} strong style={{ color: range.getColor(amount, draft, token) }}>
                  {amount > 0 ? '+' : ''}
                  {formatTransactionAmount(amount)}
                </Text>
              );
            })}
          </Space>
        </div>
      )}
    </Form>
  );
};

export const Settings: React.FC = () => {
  const { loaded } = useSettings();

  return (
    <div style={{ maxWidth: 640 }}>
      <Title level={3} style={{ marginTop: 0 }}>
        Settings
      </Title>

      <Space orientation="vertical" size={16} style={{ width: '100%' }}>
        <Card title="Expense amount shading">
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            Expense amounts on transaction cards are shaded from light red (at the minimum) to deep red (at or above
            the maximum). Expenses below the minimum are shown in grey. Changes save automatically.
          </Text>
          {/* Forms mount after load so their drafts start from the saved values */}
          {loaded ? <ShadingForm range={EXPENSE_RANGE} /> : <Spin />}
        </Card>

        <Card title="Income amount shading">
          <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
            Income amounts on transaction cards are shaded from light green (at the minimum) to deep green (at or
            above the maximum). Income below the minimum is shown in grey. Changes save automatically.
          </Text>
          {loaded ? <ShadingForm range={INCOME_RANGE} /> : <Spin />}
        </Card>
      </Space>
    </div>
  );
};
