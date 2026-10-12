import React from 'react';
import { Card, Statistic, Row, Col, Progress, Typography, Space, theme } from 'antd';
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
            valueStyle={{ fontSize: 20 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            Carried over from initial / ledger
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
            valueStyle={{ color: token.colorSuccess, fontSize: 20 }}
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
            valueStyle={{ color: token.colorError, fontSize: 20 }}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            Net change: {formatNumber(netChange)}
          </Text>
        </Card>
      </Col>

      <Col xs={24} sm={12} md={6}>
        <Card size="small">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Statistic
              title={
                <Space size={4}>
                  <PieChartOutlined />
                  <span>Remaining</span>
                </Space>
              }
              value={formatNumber(endingBalance)}
              valueStyle={{
                color: endingBalance >= 0 ? token.colorText : token.colorError,
                fontSize: 20,
              }}
            />
            <div style={{ textAlign: 'right' }}>
              <Progress
                type="circle"
                percent={Math.max(0, Math.min(100, Math.round(remainingPct)))}
                size={48}
                format={() => `${remainingPct}%`}
                status={remainingPct < 20 ? 'exception' : 'normal'}
              />
            </div>
          </div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            Remaining of available funds
          </Text>
        </Card>
      </Col>
    </Row>
  );
};
