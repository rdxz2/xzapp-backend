import React, { useState } from 'react';
import { Card, Row, Col, Typography, Space, Button, Tooltip, theme, Grid } from 'antd';
import {
  ArrowUpOutlined,
  ArrowDownOutlined,
  WalletOutlined,
  PieChartOutlined,
  EditOutlined,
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

  const startingBalance = Number(stats.starting_balance);
  const totalIncome = stats.defined_income !== undefined ? Number(stats.defined_income) : Number(stats.total_income);
  
  // Sum of all categories' monthly_budget to compute Unallocated
  const totalAllocatedBudget = categories.reduce((sum, cat) => {
    return sum + (cat.monthly_budget ? Number(cat.monthly_budget) : 0);
  }, 0);
  const unallocatedIncome = totalIncome - totalAllocatedBudget;

  // Realized expenses (is_paid = true)
  const realizedExpenses = Math.abs(Number(stats.total_expenses));
  // Unrealized / total expenses (all transactions)
  const unrealizedExpenses = stats.expected_expenses !== undefined
    ? Math.abs(Number(stats.expected_expenses))
    : realizedExpenses;

  // Ending balance / remaining funds:
  const realizedEndingBalance = Number(stats.ending_balance);
  const unrealizedEndingBalance = stats.expected_ending_balance !== undefined
    ? Number(stats.expected_ending_balance)
    : realizedEndingBalance;

  const hasUnrealizedExpenses = Math.abs(realizedExpenses - unrealizedExpenses) >= 0.01;
  const hasUnrealizedRemaining = Math.abs(realizedEndingBalance - unrealizedEndingBalance) >= 0.01;

  // Percentages
  const realizedPct = stats.remaining_percentage;
  const unrealizedPct = stats.expected_percentage !== undefined
    ? stats.expected_percentage
    : realizedPct;

  const { getColor } = useStatusColor();
  const primaryBarColor = getColor(realizedPct, { preset: 'banner' });
  const secondaryBarColor = getColor(unrealizedPct, { preset: 'banner' });

  // Clamped percentages for the visual bar (0 - 100%)
  const clampedRealizedPct = Math.max(0, Math.min(100, realizedPct));
  const clampedUnrealizedPct = Math.max(0, Math.min(100, unrealizedPct));

  // Determine width of base vs diff bar:
  // Typically unrealizedPct <= realizedPct when expenses are positive.
  // The darker/current bar represents Realized Remaining.
  // The lighter/transparent portion represents the diff between Realized and Unrealized.
  const baseBarWidth = Math.min(clampedRealizedPct, clampedUnrealizedPct);
  const diffBarWidth = Math.abs(clampedRealizedPct - clampedUnrealizedPct);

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
      <Card
        size="small"
        style={{ marginBottom: 20 }}
        styles={{
          body: {
            padding: '16px 20px',
          },
        }}
      >
        <Row align="stretch">
          {/* 1. Starting Balance - 18% desktop width */}
          <Col
            xs={24}
            sm={12}
            lg={{ flex: '1 1 18%' }}
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              borderRight: (isDesktop || isTablet) ? `1px solid ${token.colorSplit}` : undefined,
              borderBottom: !isDesktop ? `1px solid ${token.colorSplit}` : undefined,
              padding: isDesktop
                ? '0 20px 0 0'
                : isTablet
                ? '0 16px 16px 0'
                : '0 0 14px 0',
            }}
          >
            <div>
              <div style={{ color: token.colorTextDescription, fontSize: 13, marginBottom: 4 }}>
                <Space size={4}>
                  <WalletOutlined />
                  <span>Starting Balance</span>
                </Space>
              </div>
              <div style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.3 }}>
                <HumanAmount value={startingBalance} />
              </div>
            </div>
            <div style={{ marginTop: 6 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                Carry-over from previous month
              </Text>
            </div>
          </Col>

          {/* 2. Total Income & Unallocated - 25% desktop width */}
          <Col
            xs={24}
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
                : '14px 0',
            }}
          >
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <div style={{ color: token.colorTextDescription, fontSize: 13 }}>
                  <Space size={4}>
                    <ArrowUpOutlined style={{ color: token.colorSuccess }} />
                    <span>Total Income</span>
                  </Space>
                </div>
                {onUpdateMobIncome && (
                  <Tooltip title="Define Total Income for this MOB">
                    <Button
                      type="text"
                      size="small"
                      icon={<EditOutlined style={{ fontSize: 12 }} />}
                      onClick={handleOpenIncomeModal}
                      style={{ color: token.colorTextSecondary, width: 20, height: 20, padding: 0 }}
                    />
                  </Tooltip>
                )}
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  flexWrap: 'wrap',
                  gap: 4,
                  lineHeight: 1.3,
                  fontSize: 20,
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
                      fontSize: 12,
                      fontWeight: 400,
                      color: unallocatedIncome < 0 ? token.colorError : token.colorTextSecondary,
                    }}
                  >
                    (
                    <HumanAmount
                      value={unallocatedIncome}
                      style={{
                        fontWeight: 500,
                        color: unallocatedIncome < 0 ? token.colorError : token.colorTextSecondary,
                      }}
                    />
                    {' '}unallocated)
                  </span>
                )}
              </div>
            </div>

            <div>
              {/* Income Progress Bar (Allocated green + Unallocated grey/secondary) */}
              <div style={{ marginTop: 6, marginBottom: 4 }}>
                <div
                  style={{
                    width: '100%',
                    height: 6,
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

              {/* <Text type="secondary" style={{ fontSize: 12 }}>
                Allocated:{' '}
                <HumanAmount
                  value={totalAllocatedBudget}
                  strong
                  style={{
                    fontSize: 12,
                    color: token.colorTextSecondary,
                  }}
                />
                {totalIncome > 0 ? ` (${allocatedPct}%)` : ''}
              </Text> */}
            </div>
          </Col>

          {/* 3. Total Expenses (Realized vs Unrealized) - 23% desktop width */}
          <Col
            xs={24}
            sm={12}
            lg={{ flex: '1 1 23%' }}
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              borderRight: (isDesktop || isTablet) ? `1px solid ${token.colorSplit}` : undefined,
              borderBottom: isMobile ? `1px solid ${token.colorSplit}` : undefined,
              padding: isDesktop
                ? '0 20px'
                : isTablet
                ? '16px 16px 0 0'
                : '14px 0',
            }}
          >
            <div>
              <div style={{ color: token.colorTextDescription, fontSize: 13, marginBottom: 4 }}>
                <Space size={4}>
                  <ArrowDownOutlined style={{ color: token.colorError }} />
                  <span>Total Expenses</span>
                </Space>
              </div>
              <div
                style={{
                  fontSize: 20,
                  fontWeight: 600,
                  lineHeight: 1.3,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                <HumanAmount
                  value={realizedExpenses}
                  style={{ color: token.colorError }}
                />
                {hasUnrealizedExpenses && (
                  <>
                    <span style={{ color: token.colorTextQuaternary, margin: '0 6px', fontWeight: 400 }}>
                      /
                    </span>
                    <HumanAmount
                      value={unrealizedExpenses}
                      style={{ color: token.colorError, opacity: 0.45 }}
                    />
                  </>
                )}
              </div>
            </div>
            <div style={{ marginTop: 6 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {hasUnrealizedExpenses ? 'Realized (Paid) / Unrealized (Unpaid)' : 'Realized (Paid)'}
              </Text>
            </div>
          </Col>

          {/* 4. Combined Remaining Section - 34% desktop width */}
          <Col
            xs={24}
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
                : '14px 0 0 0',
            }}
          >
            <div>
              <div style={{ color: token.colorTextDescription, fontSize: 13, marginBottom: 4 }}>
                <Space size={4}>
                  <PieChartOutlined />
                  <span>Remaining</span>
                </Space>
              </div>
              <div
                style={{
                  fontSize: 20,
                  fontWeight: 600,
                  lineHeight: 1.3,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                <HumanAmount
                  value={realizedEndingBalance}
                  style={{
                    color: primaryBarColor,
                  }}
                />
                {hasUnrealizedRemaining && (
                  <>
                    <span style={{ color: token.colorTextQuaternary, margin: '0 6px', fontWeight: 400 }}>
                      /
                    </span>
                    <HumanAmount
                      value={unrealizedEndingBalance}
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
              <div style={{ marginTop: 2, display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Realized (Paid){' '}
                  <Text strong style={{ color: primaryBarColor, fontSize: 12 }}>
                    ({realizedPct}%)
                  </Text>
                </Text>
                {hasUnrealizedRemaining && (
                  <>
                    <span style={{ color: token.colorTextQuaternary }}>/</span>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Unrealized (Unpaid){' '}
                      <Text style={{ color: secondaryBarColor, opacity: 0.65, fontWeight: 600, fontSize: 12 }}>
                        ({unrealizedPct}%)
                      </Text>
                    </Text>
                  </>
                )}
              </div>

              {/* Custom dual-segmented progress bar */}
              <div style={{ marginTop: 6, marginBottom: 2 }}>
                <div
                  style={{
                    width: '100%',
                    height: 6,
                    borderRadius: 100,
                    backgroundColor: token.colorFillTertiary || 'rgba(0, 0, 0, 0.06)',
                    overflow: 'hidden',
                    display: 'flex',
                  }}
                >
                  {/* Base bar */}
                  <div
                    style={{
                      width: `${hasUnrealizedRemaining ? baseBarWidth : clampedRealizedPct}%`,
                      height: '100%',
                      backgroundColor: primaryBarColor,
                      transition: 'width 0.3s ease',
                    }}
                  />
                  {/* Diff bar (lighter/more transparent) */}
                  {hasUnrealizedRemaining && (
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
