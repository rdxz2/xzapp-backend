import { useState } from 'react';
import { Card, Typography, InputNumber, Space, Form, Spin, theme } from 'antd';
import { useSettings } from '../hooks/useSettings';
import type { AppSettings } from '../hooks/useSettings';
import { useFeedback } from '../hooks/useFeedback';
import { getExpenseShadeColor } from '../utils/expenseShade';
import { amountFormatter, amountParser, formatTransactionAmount, handleAmountKeyDown } from '../utils/formatters';

const { Title, Text } = Typography;

/** Sample amounts spread around the configured range for the live preview */
const previewAmounts = (min: number, max: number): number[] => {
  const span = max - min;
  const below = min > 0 ? [Math.round(min / 2)] : [];
  return [...below, min, min + span * 0.25, min + span * 0.5, min + span * 0.75, max];
};

const ShadingForm: React.FC = () => {
  const { token } = theme.useToken();
  const message = useFeedback();
  const { settings, updateSettings } = useSettings();
  const [draft, setDraft] = useState<AppSettings>(settings);

  const isValid = draft.expenseShadeMin >= 0 && draft.expenseShadeMax > draft.expenseShadeMin;

  // Saves when an input loses focus or Enter is pressed, if the values are valid and changed
  const commit = async () => {
    if (!isValid) return;
    if (draft.expenseShadeMin === settings.expenseShadeMin && draft.expenseShadeMax === settings.expenseShadeMax) {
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
          <InputNumber
            {...inputProps}
            value={draft.expenseShadeMin}
            onChange={(v) => setDraft((d) => ({ ...d, expenseShadeMin: Number(v ?? 0) }))}
          />
        </Form.Item>
        <Form.Item
          label="Maximum amount"
          style={{ marginBottom: 12 }}
          validateStatus={isValid ? undefined : 'error'}
          help={isValid ? undefined : 'Maximum must be greater than minimum'}
        >
          <InputNumber
            {...inputProps}
            value={draft.expenseShadeMax}
            onChange={(v) => setDraft((d) => ({ ...d, expenseShadeMax: Number(v ?? 0) }))}
          />
        </Form.Item>
      </Space>

      {isValid && (
        <div>
          <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 6 }}>
            Preview
          </Text>
          <Space wrap size={[16, 4]}>
            {previewAmounts(draft.expenseShadeMin, draft.expenseShadeMax).map((amount) => (
              <Text key={amount} strong style={{ color: getExpenseShadeColor(-amount, draft, token) }}>
                {formatTransactionAmount(amount)}
              </Text>
            ))}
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

      <Card title="Expense amount shading">
        <Text type="secondary" style={{ display: 'block', marginBottom: 16 }}>
          Expense amounts on transaction cards are shaded from light red (at the minimum) to deep red (at or above
          the maximum). Expenses below the minimum are shown in grey. Changes save automatically.
        </Text>
        {/* Form mounts after load so its draft starts from the saved values */}
        {loaded ? <ShadingForm /> : <Spin />}
      </Card>
    </div>
  );
};
