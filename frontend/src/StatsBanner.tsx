import React from 'react';
import { Card, Statistic, Row, Col, Typography, Space, theme } from 'antd';
import {
  ArrowUpOutlined,
  ArrowDownOutlined,
  WalletOutlined,
  PieChartOutlined,
} from '@ant-design/icons';
import type { BoardStats } from './types';

const { Text } = Typography;

interface StatsBannerProps {
  stats: BoardStats;
}

export const StatsBanner: React.FC<StatsBannerProps> = ({ stats }) => {
  const { token } = theme.useToken();

  const startingBalance = Number(stats.starting_balance);
  const income = Number(stats.total_income);
  const expenses = Number(stats.total_expenses);
  const endingBalance = Number(stats.ending_balance);
  const netChange = Number(stats.net_change);
  const remainingPct = stats.remaining_percentage;

  const formatNumber = (num: number) => {
    return new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    }).format(num);
  };

  // Determine remaining card fill color & border based on percentage:
  // 0-30: red, 31-60: yellow, 61-100: green
  const getRemainingStyle = (pct: number) => {
    let color = 'rgba(82, 196, 26, 0.2)';
    let borderColor = 'rgba(82, 196, 26, 0.35)';

    if (pct <= 30) {
      color = 'rgba(255, 77, 79, 0.2)';
      borderColor = 'rgba(255, 77, 79, 0.35)';
    } else if (pct <= 60) {
      color = 'rgba(250, 173, 20, 0.2)';
      borderColor = 'rgba(250, 173, 20, 0.35)';
    }

    const fillPercent = Math.max(0, Math.min(100, pct));

    return {
      background: `linear-gradient(to right, ${color} 0%, ${color} ${fillPercent}%, transparent ${fillPercent}%, transparent 100%)`,
      borderColor,
    };
  };

  const remainingStyle = getRemainingStyle(remainingPct);

  return (
    <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
      <Col xs={24} sm={12} md={6}>
        <Card size="small">
          <Statistic
            title={
              <Space size={4}>
                <WalletOutlined />
                <span>Starting Balance</span>
              </Space>
            }
            value={formatNumber(startingBalance)}
            styles={{ content: { fontSize: 20 } }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {/* Carried over from initial / ledger */}
            Carry-over from previous month
          </Text>
        </Card>
      </Col>

      <Col xs={24} sm={12} md={6}>
        <Card size="small">
          <Statistic
            title={
              <Space size={4}>
                <ArrowUpOutlined style={{ color: token.colorSuccess }} />
                <span>Total Income</span>
              </Space>
            }
            value={formatNumber(income)}
            styles={{ content: { color: token.colorSuccess, fontSize: 20 } }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            Added in this MOB
          </Text>
        </Card>
      </Col>

      <Col xs={24} sm={12} md={6}>
        <Card size="small">
          <Statistic
            title={
              <Space size={4}>
                <ArrowDownOutlined style={{ color: token.colorError }} />
                <span>Total Expenses</span>
              </Space>
            }
            value={formatNumber(expenses)}
            styles={{ content: { color: token.colorError, fontSize: 20 } }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            Net change: {formatNumber(netChange)}
          </Text>
        </Card>
      </Col>

      <Col xs={24} sm={12} md={6}>
        <Card
          size="small"
          style={{
            ...remainingStyle,
            transition: 'background-color 0.3s ease, border-color 0.3s ease',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Statistic
              title={
                <Space size={4}>
                  <PieChartOutlined />
                  <span>Remaining</span>
                </Space>
              }
              value={formatNumber(endingBalance)}
              styles={{
                content: {
                  color: endingBalance >= 0 ? token.colorText : token.colorError,
                  fontSize: 20,
                },
              }}
            />
            <div style={{ textAlign: 'right', paddingLeft: 8 }}>
              <span
                style={{
                  fontSize: 28,
                  fontWeight: 700,
                  lineHeight: 1,
                  display: 'inline-block',
                }}
              >
                {remainingPct}%
              </span>
            </div>
          </div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Remaining funds
          </Text>
        </Card>
      </Col>
    </Row>
  );
};
