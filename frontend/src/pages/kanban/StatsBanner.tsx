import React, { useState } from 'react';
import { Card, Row, Col, Typography, Space, Button, Tooltip, theme, Grid } from 'antd';
import {
  ArrowUpOutlined,
  ArrowDownOutlined,
  WalletOutlined,
  PieChartOutlined,
  EditOutlined,
  DownOutlined,
  UpOutlined,
} from '@ant-design/icons';
import type { BoardStats, Category } from '../../types';
import { HumanAmount } from '../../components/HumanAmount';
import { EditMonthIncomeModal } from './EditMonthIncomeModal';
import { useStatusColor } from '../../utils/statusColor';

const { Text } = Typography;
const { useBreakpoint } = Grid;

interface StatsBannerProps {
  stats: BoardStats;
  categories?: Category[];
  onUpdateMobIncome?: (income: number) => Promise<void>;
}

export const StatsBanner: React.FC<StatsBannerProps> = ({ stats, categories = [], onUpdateMobIncome }) => {
  const { token } = theme.useToken();
  const screens = useBreakpoint();
  const isDesktop = screens.lg ?? true;
  const isTablet = !isDesktop && (screens.sm ?? false);
  const isMobile = !isDesktop && !isTablet;
  const [isIncomeModalOpen, setIsIncomeModalOpen] = useState(false);
  const [incomeSubmitting, setIncomeSubmitting] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth < 768;
    }
    return false;
  });

  const startingBalance = Number(stats.starting_balance);
  const totalIncome = stats.defined_income !== undefined ? Number(stats.defined_income) : Number(stats.total_income);
  
  // Sum of all categories' monthly_budget to compute Unallocated
  const totalAllocatedBudget = categories.reduce((sum, cat) => {
    return sum + (cat.monthly_budget ? Number(cat.monthly_budget) : 0);
  }, 0);
  const unallocatedIncome = totalIncome - totalAllocatedBudget;

  // Paid expenses (is_paid = true)
  const paidExpenses = Math.abs(Number(stats.total_expenses));
  // Unpaid / total expenses (all transactions)
  const unpaidExpenses = stats.expected_expenses !== undefined
    ? Math.abs(Number(stats.expected_expenses))
    : paidExpenses;

  // Ending balance / remaining funds:
  const paidEndingBalance = Number(stats.ending_balance);
  const unpaidEndingBalance = stats.expected_ending_balance !== undefined
    ? Number(stats.expected_ending_balance)
    : paidEndingBalance;

  const hasUnpaidExpenses = Math.abs(paidExpenses - unpaidExpenses) >= 0.01;
  const hasUnpaidRemaining = Math.abs(paidEndingBalance - unpaidEndingBalance) >= 0.01;

  // Percentages
  const paidPct = stats.remaining_percentage;
  const unpaidPct = stats.expected_percentage !== undefined
    ? stats.expected_percentage
    : paidPct;

  const { getColor } = useStatusColor();
  const primaryBarColor = getColor(paidPct, { preset: 'banner' });
  const secondaryBarColor = getColor(unpaidPct, { preset: 'banner' });

  // Clamped percentages for the visual bar (0 - 100%)
  const clampedPaidPct = Math.max(0, Math.min(100, paidPct));
  const clampedUnpaidPct = Math.max(0, Math.min(100, unpaidPct));

  // Determine width of base vs diff bar:
  // Typically unpaidPct <= paidPct when expenses are positive.
  // The darker/current bar represents Paid Remaining.
  // The lighter/transparent portion represents the diff between Paid and Unpaid.
  const baseBarWidth = Math.min(clampedPaidPct, clampedUnpaidPct);
  const diffBarWidth = Math.abs(clampedPaidPct - clampedUnpaidPct);

  // Income allocated vs unallocated
  const allocatedPct = totalIncome > 0
    ? Math.max(0, Math.min(100, Math.round((totalAllocatedBudget / totalIncome) * 100)))
    : 0;
  const unallocatedPct = totalIncome > 0
    ? Math.max(0, Math.min(100 - allocatedPct, Math.round((Math.max(0, unallocatedIncome) / totalIncome) * 100)))
    : 0;

  const handleOpenIncomeModal = () => {
    setIsIncomeModalOpen(true);
  };

  const handleSaveIncome = async (values: { income: number }) => {
    if (!onUpdateMobIncome) return;
    try {
      setIncomeSubmitting(true);
      await onUpdateMobIncome(values.income);
      setIsIncomeModalOpen(false);
    } finally {
      setIncomeSubmitting(false);
    }
  };

  return (
    <>
      {isMobile && isCollapsed ? (
        <Card
          size="small"
          style={{ marginBottom: 8 }}
          styles={{
            body: {
              padding: '6px 10px',
            },
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, flexWrap: 'wrap' }}>
              <span style={{ color: token.colorTextSecondary }}>Expenses:</span>
              <HumanAmount value={paidExpenses} style={{ color: token.colorError, fontWeight: 600 }} />
              <span style={{ color: token.colorSplit }}>•</span>
              <span style={{ color: token.colorTextSecondary }}>Remaining:</span>
              <HumanAmount value={paidEndingBalance} style={{ color: primaryBarColor, fontWeight: 600 }} />
              <Text strong style={{ color: primaryBarColor, fontSize: 12 }}>({paidPct}%)</Text>
            </div>
            <Tooltip title="Expand monthly stats">
              <Button
                type="text"
                size="small"
                icon={<DownOutlined style={{ fontSize: 12 }} />}
                onClick={() => setIsCollapsed(false)}
                aria-label="Expand stats banner"
                style={{ width: 22, height: 22, padding: 0 }}
              />
            </Tooltip>
          </div>
        </Card>
      ) : (
        <Card
          size="small"
          style={{ marginBottom: isMobile ? 8 : 20 }}
          styles={{
            body: {
              padding: isMobile ? '8px 10px' : '16px 20px',
            },
          }}
        >
          <Row align="stretch">
            {/* 1. Starting Balance - 18% desktop width / 50% on mobile */}
            <Col
              xs={12}
              sm={12}
              lg={{ flex: '1 1 18%' }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                borderRight: `1px solid ${token.colorSplit}`,
                borderBottom: !isDesktop ? `1px solid ${token.colorSplit}` : undefined,
                padding: isDesktop
                  ? '0 20px 0 0'
                  : isTablet
                  ? '0 16px 16px 0'
                  : '0 8px 10px 0',
              }}
            >
              <div>
                <div style={{ color: token.colorTextDescription, fontSize: isMobile ? 12 : 13, marginBottom: 2 }}>
                  <Space size={4}>
                    <WalletOutlined />
                    <span>Starting</span>
                  </Space>
                </div>
                <div style={{ fontSize: isMobile ? 16 : 20, fontWeight: 600, lineHeight: 1.3 }}>
                  <HumanAmount value={startingBalance} />
                </div>
              </div>
              <div style={{ marginTop: isMobile ? 4 : 6 }}>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  Carry-over
                </Text>
              </div>
            </Col>

            {/* 2. Total Income & Unallocated - 25% desktop width / 50% on mobile */}
            <Col
              xs={12}
              sm={12}
              lg={{ flex: '1 1 25%' }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                borderRight: isDesktop ? `1px solid ${token.colorSplit}` : undefined,
                borderBottom: !isDesktop ? `1px solid ${token.colorSplit}` : undefined,
                padding: isDesktop
                  ? '0 20px'
                  : isTablet
                  ? '0 0 16px 16px'
                  : '0 0 10px 8px',
              }}
            >
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                  <div style={{ color: token.colorTextDescription, fontSize: isMobile ? 12 : 13 }}>
                    <Space size={4}>
                      <ArrowUpOutlined style={{ color: token.colorSuccess }} />
                      <span>Total Income</span>
                    </Space>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                    {onUpdateMobIncome && (
                      <Tooltip title="Define Total Income">
                        <Button
                          type="text"
                          size="small"
                          icon={<EditOutlined style={{ fontSize: 11 }} />}
                          onClick={handleOpenIncomeModal}
                          style={{ color: token.colorTextSecondary, width: 20, height: 20, padding: 0 }}
                        />
                      </Tooltip>
                    )}
                    {isMobile && (
                      <Tooltip title="Collapse stats">
                        <Button
                          type="text"
                          size="small"
                          icon={<UpOutlined style={{ fontSize: 11 }} />}
                          onClick={() => setIsCollapsed(true)}
                          style={{ color: token.colorTextSecondary, width: 20, height: 20, padding: 0 }}
                        />
                      </Tooltip>
                    )}
                  </div>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'baseline',
                    flexWrap: 'wrap',
                    gap: 4,
                    lineHeight: 1.3,
                    fontSize: isMobile ? 16 : 20,
                    fontWeight: 600,
                  }}
                >
                  <HumanAmount
                    value={totalIncome}
                    style={{ color: token.colorSuccess }}
                  />
                  {Math.abs(unallocatedIncome) >= 0.01 && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 400,
                        color: unallocatedIncome < 0 ? token.colorError : token.colorTextSecondary,
                        display: isMobile ? 'block' : 'inline',
                      }}
                    >
                      ({unallocatedIncome < 0 ? '-' : ''}
                      <HumanAmount
                        value={Math.abs(unallocatedIncome)}
                        style={{
                          fontWeight: 500,
                          color: unallocatedIncome < 0 ? token.colorError : token.colorTextSecondary,
                        }}
                      /> unalloc)
                    </span>
                  )}
                </div>
              </div>

              <div>
                {/* Income Progress Bar (Allocated green + Unallocated grey/secondary) */}
                <div style={{ marginTop: isMobile ? 4 : 6, marginBottom: 2 }}>
                  <div
                    style={{
                      width: '100%',
                      height: isMobile ? 4 : 6,
                      borderRadius: 100,
                      backgroundColor: token.colorFillTertiary || 'rgba(0, 0, 0, 0.06)',
                      overflow: 'hidden',
                      display: 'flex',
                    }}
                  >
                    <div
                      style={{
                        width: `${allocatedPct}%`,
                        height: '100%',
                        backgroundColor: token.colorSuccess,
                        transition: 'width 0.3s ease',
                      }}
                    />
                    <div
                      style={{
                        width: `${unallocatedPct}%`,
                        height: '100%',
                        backgroundColor: token.colorTextQuaternary,
                        transition: 'width 0.3s ease',
                      }}
                    />
                  </div>
                </div>
              </div>
            </Col>

            {/* 3. Total Expenses (Paid vs Unpaid) - 23% desktop width / 50% on mobile */}
            <Col
              xs={12}
              sm={12}
              lg={{ flex: '1 1 23%' }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                borderRight: `1px solid ${token.colorSplit}`,
                borderBottom: undefined,
                padding: isDesktop
                  ? '0 20px'
                  : isTablet
                  ? '16px 16px 0 0'
                  : '10px 8px 0 0',
              }}
            >
              <div>
                <div style={{ color: token.colorTextDescription, fontSize: isMobile ? 12 : 13, marginBottom: 2 }}>
                  <Space size={4}>
                    <ArrowDownOutlined style={{ color: token.colorError }} />
                    <span>Expenses</span>
                  </Space>
                </div>
                <div
                  style={{
                    fontSize: isMobile ? 16 : 20,
                    fontWeight: 600,
                    lineHeight: 1.3,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  <HumanAmount
                    value={paidExpenses}
                    style={{ color: token.colorError }}
                  />
                  {hasUnpaidExpenses && (
                    <>
                      <span style={{ color: token.colorTextQuaternary, margin: '0 4px', fontWeight: 400 }}>
                        /
                      </span>
                      <HumanAmount
                        value={unpaidExpenses}
                        style={{ color: token.colorError, opacity: 0.45 }}
                      />
                    </>
                  )}
                </div>
              </div>
              <div style={{ marginTop: isMobile ? 4 : 6 }}>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  {hasUnpaidExpenses ? 'Paid / Unpaid' : 'Paid'}
                </Text>
              </div>
            </Col>

            {/* 4. Combined Remaining Section - 34% desktop width / 50% on mobile */}
            <Col
              xs={12}
              sm={12}
              lg={{ flex: '1 1 34%' }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: isDesktop
                  ? '0 0 0 20px'
                  : isTablet
                  ? '16px 0 0 16px'
                  : '10px 0 0 8px',
              }}
            >
              <div>
                <div style={{ color: token.colorTextDescription, fontSize: isMobile ? 12 : 13, marginBottom: 2 }}>
                  <Space size={4}>
                    <PieChartOutlined />
                    <span>Remaining</span>
                  </Space>
                </div>
                <div
                  style={{
                    fontSize: isMobile ? 16 : 20,
                    fontWeight: 600,
                    lineHeight: 1.3,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  <HumanAmount
                    value={paidEndingBalance}
                    style={{
                      color: primaryBarColor,
                    }}
                  />
                  {hasUnpaidRemaining && (
                    <>
                      <span style={{ color: token.colorTextQuaternary, margin: '0 4px', fontWeight: 400 }}>
                        /
                      </span>
                      <HumanAmount
                        value={unpaidEndingBalance}
                        style={{
                          color: secondaryBarColor,
                          opacity: 0.45,
                        }}
                      />
                    </>
                  )}
                </div>
              </div>

              <div>
                <div style={{ marginTop: 2, display: 'flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    {isMobile ? '' : 'Paid '}
                    <Text strong style={{ color: primaryBarColor, fontSize: 11 }}>
                      ({paidPct}%)
                    </Text>
                  </Text>
                  {hasUnpaidRemaining && (
                    <>
                      <span style={{ color: token.colorTextQuaternary }}>/</span>
                      <Text type="secondary" style={{ fontSize: 11 }}>
                        <Text style={{ color: secondaryBarColor, opacity: 0.65, fontWeight: 600, fontSize: 11 }}>
                          ({unpaidPct}%)
                        </Text>
                      </Text>
                    </>
                  )}
                </div>

                {/* Custom dual-segmented progress bar */}
                <div style={{ marginTop: isMobile ? 4 : 6, marginBottom: 2 }}>
                  <div
                    style={{
                      width: '100%',
                      height: isMobile ? 4 : 6,
                      borderRadius: 100,
                      backgroundColor: token.colorFillTertiary || 'rgba(0, 0, 0, 0.06)',
                      overflow: 'hidden',
                      display: 'flex',
                    }}
                  >
                    {/* Base bar */}
                    <div
                      style={{
                        width: `${hasUnpaidRemaining ? baseBarWidth : clampedPaidPct}%`,
                        height: '100%',
                        backgroundColor: primaryBarColor,
                        transition: 'width 0.3s ease',
                      }}
                    />
                    {/* Diff bar (lighter/more transparent) */}
                    {hasUnpaidRemaining && (
                      <div
                        style={{
                          width: `${diffBarWidth}%`,
                          height: '100%',
                          backgroundColor: secondaryBarColor,
                          opacity: 0.35,
                          transition: 'width 0.3s ease',
                        }}
                      />
                    )}
                  </div>
                </div>
              </div>
            </Col>
          </Row>
        </Card>
      )}

      {/* Modal to define/update MOB total income */}
      <EditMonthIncomeModal
        open={isIncomeModalOpen}
        initialIncome={totalIncome}
        confirmLoading={incomeSubmitting}
        onCancel={() => {
          if (incomeSubmitting) return;
          setIsIncomeModalOpen(false);
        }}
        onFinish={handleSaveIncome}
      />
    </>
  );
};

