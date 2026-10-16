import React, { useEffect, useState, useMemo } from 'react';
import {
  Card,
  Row,
  Col,
  Statistic,
  Select,
  Radio,
  DatePicker,
  Button,
  Segmented,
  Table,
  Tag,
  Progress,
  Typography,
  Space,
  Spin,
  Alert,
  Tooltip,
  theme,
} from 'antd';
import {
  WalletOutlined,
  ArrowUpOutlined,
  ArrowDownOutlined,
  RiseOutlined,
  CheckCircleOutlined,
  CalendarOutlined,
  PieChartOutlined,
  BarChartOutlined,
  FilterOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import { Column, Pie, Line } from '@ant-design/plots';
import dayjs from 'dayjs';
import type { Board, InsightsData } from '../types';
import { getInsights } from '../api';
import { formatWholeAmount } from '../utils/formatters';

const { Text } = Typography;

export interface DashboardProps {
  boards: Board[];
  selectedBoardId: number | null;
  selectedMob: string;
  isDarkMode: boolean;
}

export const Dashboard: React.FC<DashboardProps> = ({
  boards,
  selectedBoardId,
  selectedMob,
  isDarkMode,
}) => {
  const { token } = theme.useToken();

  // Filter states
  // Board selection: 'all' or specific board IDs
  const [selectedBoardIds, setSelectedBoardIds] = useState<number[]>(
    selectedBoardId ? [selectedBoardId] : []
  );

  // Time scope mode: 'single' (focused on 1 MOB) or 'range' (multi-MOB trends)
  const [timeScope, setTimeScope] = useState<'single' | 'range'>('range');
  const [singleMob, setSingleMob] = useState<string>(selectedMob);

  // Default to 6-month window ending on selectedMob
  const defaultRangeStart = useMemo(() => {
    return dayjs(selectedMob, 'YYYY-MM').subtract(5, 'month').format('YYYY-MM');
  }, [selectedMob]);

  const [rangeStart, setRangeStart] = useState<string>(defaultRangeStart);
  const [rangeEnd, setRangeEnd] = useState<string>(selectedMob);

  // Split / grouping dimension for charts: 'board' | 'category' | 'type'
  const [groupingDimension, setGroupingDimension] = useState<'board' | 'category' | 'type'>('board');

  // Trend Granularity: 'monthly' (MOB) or 'weekly'
  const [trendGranularity, setTrendGranularity] = useState<'monthly' | 'weekly'>('monthly');

  // Metric filter: 'expenses' | 'income' | 'both'
  const [metricFilter, setMetricFilter] = useState<'expenses' | 'income' | 'both'>('expenses');

  // Data states. Loading is derived: a request is pending until its key has been fetched.
  const [data, setData] = useState<InsightsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);

  const insightsParams = useMemo(() => {
    const boardIdsParam = selectedBoardIds.length > 0 ? selectedBoardIds.join(',') : undefined;
    return timeScope === 'single'
      ? { board_ids: boardIdsParam, mob: singleMob }
      : { board_ids: boardIdsParam, start_mob: rangeStart, end_mob: rangeEnd };
  }, [selectedBoardIds, timeScope, singleMob, rangeStart, rangeEnd]);

  const requestKey = `${JSON.stringify(insightsParams)}#${refreshCount}`;
  const loading = fetchedKey !== requestKey;

  // Fetch insights whenever filters change or Refresh is clicked
  useEffect(() => {
    let ignore = false;
    getInsights(insightsParams)
      .then((res) => {
        if (ignore) return;
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        console.error(err);
        setError('Failed to load insights. Please check backend connection.');
      })
      .finally(() => {
        if (!ignore) setFetchedKey(requestKey);
      });
    return () => {
      ignore = true;
    };
  }, [insightsParams, requestKey]);

  const handleRefresh = () => setRefreshCount((c) => c + 1);

  // Helper quick selections
  const handleSelectAllBoards = () => {
    setSelectedBoardIds(boards.map((b) => b.id));
  };

  const handleClearBoards = () => {
    setSelectedBoardIds([]);
  };

  const handleQuickPastMonths = (count: number) => {
    setTimeScope('range');
    const end = dayjs().format('YYYY-MM');
    const start = dayjs().subtract(count - 1, 'month').format('YYYY-MM');
    setRangeEnd(end);
    setRangeStart(start);
  };

  // -------------------------------------------------------------
  // Data Transformations for Charts
  // -------------------------------------------------------------

  // 1. Combined Trend Chart Data (Monthly MOB vs Weekly Granularity)
  const combinedTrendChartData = useMemo(() => {
    if (!data) return [];

    if (trendGranularity === 'monthly') {
      if (groupingDimension === 'board') {
        const items: { time: string; series: string; amount: number; rawAmount: number }[] = [];
        data.mob_bucket_series.forEach((s) => {
          if (metricFilter === 'expenses' || metricFilter === 'both') {
            items.push({
              time: s.mob,
              series: metricFilter === 'both' ? `${s.board_name} (Exp)` : s.board_name,
              amount: s.expenses,
              rawAmount: s.expenses,
            });
          }
          if (metricFilter === 'income' || metricFilter === 'both') {
            items.push({
              time: s.mob,
              series: metricFilter === 'both' ? `${s.board_name} (Inc)` : s.board_name,
              amount: s.income,
              rawAmount: s.income,
            });
          }
        });
        return items;
      } else {
        const items: { time: string; series: string; amount: number; rawAmount: number }[] = [];
        data.mob_trends.forEach((m) => {
          if (metricFilter === 'income' || metricFilter === 'both') {
            items.push({ time: m.mob, series: 'Income', amount: m.income, rawAmount: m.income });
          }
          if (metricFilter === 'expenses' || metricFilter === 'both') {
            items.push({ time: m.mob, series: 'Expenses', amount: m.expenses, rawAmount: m.expenses });
          }
          if (metricFilter === 'both') {
            items.push({ time: m.mob, series: 'Net Savings', amount: m.net, rawAmount: m.net });
          }
        });
        return items;
      }
    } else {
      // Weekly granularity
      if (groupingDimension === 'board') {
        const items: { time: string; series: string; amount: number; rawAmount: number }[] = [];
        data.weekly_trends.forEach((w) => {
          Object.entries(w.by_bucket).forEach(([bName, bAmt]) => {
            if (metricFilter === 'expenses' || metricFilter === 'both') {
              items.push({
                time: w.week_label,
                series: bName,
                amount: bAmt,
                rawAmount: bAmt,
              });
            }
          });
        });
        return items;
      } else {
        const items: { time: string; series: string; amount: number; rawAmount: number }[] = [];
        data.weekly_trends.forEach((w) => {
          if (metricFilter === 'income' || metricFilter === 'both') {
            items.push({ time: w.week_label, series: 'Income', amount: w.income, rawAmount: w.income });
          }
          if (metricFilter === 'expenses' || metricFilter === 'both') {
            items.push({ time: w.week_label, series: 'Expenses', amount: w.expenses, rawAmount: w.expenses });
          }
          if (metricFilter === 'both') {
            items.push({ time: w.week_label, series: 'Net Savings', amount: w.income - w.expenses, rawAmount: w.income - w.expenses });
          }
        });
        return items;
      }
    }
  }, [data, trendGranularity, groupingDimension, metricFilter]);

  // 2. Breakdown Distribution (Pie / Donut)
  const breakdownPieData = useMemo(() => {
    if (!data) return [];
    if (groupingDimension === 'board') {
      return data.bucket_breakdown
        .filter((b) => (metricFilter === 'income' ? b.income > 0 : b.expenses > 0))
        .map((b) => ({
          type: b.board_name,
          value: metricFilter === 'income' ? b.income : b.expenses,
        }));
    } else {
      return data.category_breakdown
        .filter((c) =>
          metricFilter === 'income'
            ? c.income > 0
            : c.expenses > 0
        )
        .map((c) => ({
          type: `${c.category_name} (${c.board_name})`,
          value: metricFilter === 'income' ? c.income : c.expenses,
        }));
    }
  }, [data, groupingDimension, metricFilter]);

  // 3. Daily Cumulative Burn Rate (Pacing) Data
  const dailyCumulativeData = useMemo(() => {
    if (!data) return [];
    return data.daily_cumulative.map((d) => ({
      day: `Day ${d.day_of_cycle}`,
      dayNum: d.day_of_cycle,
      amount: d.cumulative_expenses,
      daily: d.daily_expenses,
      isCurrentDay: d.is_current_day,
    }));
  }, [data]);

  // Current Day marker for Cumulative Burn Rate
  const currentDayInfo = useMemo(() => {
    if (!data || !data.is_ongoing_mob || !data.current_day_of_cycle) return null;
    return {
      dayLabel: `Day ${data.current_day_of_cycle}`,
      dayNum: data.current_day_of_cycle,
    };
  }, [data]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Dynamic Controls Header Card */}
      <Card
        size="small"
        style={{
          borderRadius: 8,
          background: isDarkMode ? '#1a1a1a' : '#fafafa',
          borderColor: isDarkMode ? '#303030' : '#f0f0f0',
        }}
      >
        <Row gutter={[16, 16]} align="middle">
          {/* Boards Filter */}
          <Col xs={24} lg={8}>
            <Space orientation="vertical" size={4} style={{ width: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text strong style={{ fontSize: 13 }}>
                  <FilterOutlined style={{ marginRight: 6 }} />
                  Boards Filter:
                </Text>
                <Space size={4}>
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0, fontSize: 12 }}
                    onClick={handleSelectAllBoards}
                  >
                    All Boards
                  </Button>
                  <Text type="secondary" style={{ fontSize: 11 }}>|</Text>
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0, fontSize: 12 }}
                    onClick={handleClearBoards}
                  >
                    Clear
                  </Button>
                </Space>
              </div>
              <Select
                mode="multiple"
                allowClear
                style={{ width: '100%' }}
                placeholder="Showing all boards (Consolidated)"
                value={selectedBoardIds}
                onChange={(vals) => setSelectedBoardIds(vals)}
                maxTagCount="responsive"
                options={boards.map((b) => ({
                  label: b.name,
                  value: b.id,
                }))}
              />
            </Space>
          </Col>

          {/* Time & MOB Scope Filter */}
          <Col xs={24} lg={9}>
            <Space orientation="vertical" size={4} style={{ width: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text strong style={{ fontSize: 13 }}>
                  <CalendarOutlined style={{ marginRight: 6 }} />
                  MOB Time Scope:
                </Text>
                <Segmented
                  size="small"
                  value={timeScope}
                  onChange={(val) => setTimeScope(val as 'single' | 'range')}
                  options={[
                    { label: 'Multi-MOB Range', value: 'range' },
                    { label: 'Single MOB', value: 'single' },
                  ]}
                />
              </div>

              {timeScope === 'single' ? (
                <Space style={{ width: '100%' }}>
                  <DatePicker
                    picker="month"
                    value={dayjs(singleMob, 'YYYY-MM')}
                    onChange={(d) => d && setSingleMob(d.format('YYYY-MM'))}
                    format="YYYY MMM"
                    allowClear={false}
                    style={{ width: '100%' }}
                  />
                  <Button size="middle" onClick={() => setSingleMob(dayjs().format('YYYY-MM'))}>
                    Current
                  </Button>
                </Space>
              ) : (
                <Space wrap style={{ width: '100%' }}>
                  <DatePicker
                    picker="month"
                    value={dayjs(rangeStart, 'YYYY-MM')}
                    onChange={(d) => d && setRangeStart(d.format('YYYY-MM'))}
                    format="YYYY MMM"
                    allowClear={false}
                    placeholder="Start MOB"
                    style={{ width: 120 }}
                  />
                  <Text type="secondary">to</Text>
                  <DatePicker
                    picker="month"
                    value={dayjs(rangeEnd, 'YYYY-MM')}
                    onChange={(d) => d && setRangeEnd(d.format('YYYY-MM'))}
                    format="YYYY MMM"
                    allowClear={false}
                    placeholder="End MOB"
                    style={{ width: 120 }}
                  />
                  <Space.Compact size="middle">
                    <Button onClick={() => handleQuickPastMonths(3)}>Last 3M</Button>
                    <Button onClick={() => handleQuickPastMonths(6)}>6M</Button>
                    <Button onClick={() => handleQuickPastMonths(12)}>1Y</Button>
                  </Space.Compact>
                </Space>
              )}
            </Space>
          </Col>

          {/* Split / Grouping & Metric controls */}
          <Col xs={24} lg={7}>
            <Space orientation="vertical" size={4} style={{ width: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text strong style={{ fontSize: 13 }}>
                  <PieChartOutlined style={{ marginRight: 6 }} />
                  Split / Group By:
                </Text>
                <Button
                  size="small"
                  icon={<ReloadOutlined />}
                  onClick={handleRefresh}
                  loading={loading}
                >
                  Refresh
                </Button>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Segmented
                  value={groupingDimension}
                  onChange={(val) => setGroupingDimension(val as 'board' | 'category' | 'type')}
                  options={[
                    { label: 'By Board', value: 'board' },
                    { label: 'By Category', value: 'category' },
                  ]}
                  style={{ flex: 1 }}
                />
                <Radio.Group
                  size="middle"
                  value={metricFilter}
                  onChange={(e) => setMetricFilter(e.target.value)}
                  optionType="button"
                  buttonStyle="solid"
                >
                  <Radio.Button value="expenses">Outflow</Radio.Button>
                  <Radio.Button value="income">Inflow</Radio.Button>
                  <Radio.Button value="both">Both</Radio.Button>
                </Radio.Group>
              </div>
            </Space>
          </Col>
        </Row>
      </Card>

      {error && <Alert type="error" message={error} showIcon />}

      {loading && !data ? (
        <div style={{ textAlign: 'center', padding: 80 }}>
          <Spin size="large" />
          <div style={{ marginTop: 16 }}>
            <Text type="secondary">Calculating cross-board insights & MOB periods...</Text>
          </div>
        </div>
      ) : data ? (
        <>
          {/* Executive KPI Summary Cards */}
          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} md={6}>
              <Card size="small" style={{ borderRadius: 8 }}>
                <Statistic
                  title={
                    <Space size={4}>
                      <ArrowUpOutlined style={{ color: token.colorSuccess }} />
                      <span>Total Income</span>
                    </Space>
                  }
                  value={formatWholeAmount(data.summary.total_income)}
                  styles={{ content: { color: token.colorSuccess, fontSize: 22, fontWeight: 600 } }}
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Across {data.mob_list.length} MOB period(s)
                </Text>
              </Card>
            </Col>

            <Col xs={24} sm={12} md={6}>
              <Card size="small" style={{ borderRadius: 8 }}>
                <Statistic
                  title={
                    <Space size={4}>
                      <ArrowDownOutlined style={{ color: token.colorError }} />
                      <span>Total Expenses</span>
                    </Space>
                  }
                  value={formatWholeAmount(data.summary.total_expenses)}
                  styles={{ content: { color: token.colorError, fontSize: 22, fontWeight: 600 } }}
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Selected boards spending
                </Text>
              </Card>
            </Col>

            <Col xs={24} sm={12} md={6}>
              <Card size="small" style={{ borderRadius: 8 }}>
                <Statistic
                  title={
                    <Space size={4}>
                      <RiseOutlined />
                      <span>Net Savings</span>
                    </Space>
                  }
                  value={formatWholeAmount(data.summary.net_savings)}
                  styles={{
                    content: {
                      color: data.summary.net_savings >= 0 ? token.colorSuccess : token.colorError,
                      fontSize: 22,
                      fontWeight: 600,
                    },
                  }}
                  suffix={
                    <Tag
                      color={data.summary.savings_rate >= 0 ? 'green' : 'red'}
                      style={{ marginLeft: 8, fontSize: 12 }}
                    >
                      {data.summary.savings_rate}% saved
                    </Tag>
                  }
                />
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Cash flow balance
                </Text>
              </Card>
            </Col>

            <Col xs={24} sm={12} md={6}>
              <Card size="small" style={{ borderRadius: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <Text type="secondary" style={{ fontSize: 14 }}>
                      <CheckCircleOutlined style={{ marginRight: 4 }} />
                      Budget Utilization
                    </Text>
                    <div style={{ fontSize: 22, fontWeight: 600, marginTop: 4 }}>
                      {data.summary.total_budget > 0
                        ? `${data.summary.budget_utilization_pct}%`
                        : 'No Allocations'}
                    </div>
                  </div>
                  {data.summary.total_budget > 0 && (
                    <Progress
                      type="circle"
                      size={44}
                      percent={Math.min(100, data.summary.budget_utilization_pct)}
                      status={data.summary.budget_utilization_pct > 100 ? 'exception' : 'normal'}
                      format={() => ''}
                    />
                  )}
                </div>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {data.summary.total_budget > 0
                    ? `Allocated: ${formatWholeAmount(data.summary.total_budget)}`
                    : 'Allocate income to categories on the board'}
                </Text>
              </Card>
            </Col>
          </Row>

          {/* Row 1 Charts: Trend Over Time & Distribution Breakdown */}
          <Row gutter={[16, 16]}>
            {/* Combined Trend Chart: Monthly MOB vs Weekly Granularity */}
            <Col xs={24} lg={15}>
              <Card
                title={
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <Space>
                      <BarChartOutlined />
                      <span>
                        {trendGranularity === 'monthly' ? 'Monthly MOB Trend' : 'Weekly Expenses & Cashflow Trend'}
                      </span>
                      <Tag color="blue">{groupingDimension === 'board' ? 'By Board' : 'Overall'}</Tag>
                    </Space>
                    <Segmented
                      size="small"
                      value={trendGranularity}
                      onChange={(v) => setTrendGranularity(v as 'monthly' | 'weekly')}
                      options={[
                        { label: 'Monthly (MOB)', value: 'monthly' },
                        { label: 'Weekly', value: 'weekly' },
                      ]}
                    />
                  </div>
                }
                style={{ borderRadius: 8, height: '100%' }}
              >
                {combinedTrendChartData.length > 0 ? (
                  <div style={{ height: 320 }}>
                    <Column
                      data={combinedTrendChartData}
                      xField="time"
                      yField="amount"
                      colorField="series"
                      group={true}
                      theme={isDarkMode ? 'dark' : 'light'}
                      tooltip={{
                        items: [
                          (d: { series?: string; amount?: number; time?: string }) => ({
                            name: d.series || 'Amount',
                            value: formatWholeAmount(d.amount || 0),
                          }),
                        ],
                      }}
                      axis={{
                        y: {
                          labelFormatter: (v: number) => formatWholeAmount(v),
                        },
                      }}
                    />
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: 60 }}>
                    <Text type="secondary">No transaction records in selected time range.</Text>
                  </div>
                )}
              </Card>
            </Col>

            {/* Distribution Pie / Donut */}
            <Col xs={24} lg={9}>
              <Card
                title={
                  <Space>
                    <PieChartOutlined />
                    <span>
                      {metricFilter === 'income' ? 'Inflow' : 'Spending'} Distribution
                    </span>
                    <Tag>{groupingDimension === 'board' ? 'By Board' : 'By Category'}</Tag>
                  </Space>
                }
                style={{ borderRadius: 8, height: '100%' }}
              >
                {breakdownPieData.length > 0 ? (
                  <div style={{ height: 320 }}>
                    <Pie
                      data={breakdownPieData}
                      angleField="value"
                      colorField="type"
                      radius={0.8}
                      innerRadius={0.5}
                      labels={[
                        {
                          text: 'type',
                          position: 'outside',
                        },
                      ]}
                      tooltip={{
                        items: [
                          (d: { type?: string; value?: number }) => ({
                            name: d.type || 'Total',
                            value: formatWholeAmount(d.value || 0),
                          }),
                        ],
                      }}
                      theme={isDarkMode ? 'dark' : 'light'}
                    />
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: 60 }}>
                    <Text type="secondary">No data available for breakdown.</Text>
                  </div>
                )}
              </Card>
            </Col>
          </Row>

          {/* Row 2: Intra-MOB Cumulative Burn Rate */}
          <Row gutter={[16, 16]}>
            <Col xs={24}>
              <Card
                title={
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <Space>
                      <RiseOutlined />
                      <span>Intra-MOB Cumulative Burn Rate (Pacing)</span>
                      <Tooltip title="Tracks total cumulative spend from Day 1 to the current date or end of the cycle.">
                        <Tag color="cyan">MOB {data.target_mob}</Tag>
                      </Tooltip>
                      {currentDayInfo && (
                        <Tag color="volcano" style={{ fontWeight: 600 }}>
                          Current Date: {currentDayInfo.dayLabel}
                        </Tag>
                      )}
                    </Space>
                    {data.is_ongoing_mob && (
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        Ongoing cycle capped to today ({currentDayInfo?.dayLabel ?? 'Now'})
                      </Text>
                    )}
                  </div>
                }
                style={{ borderRadius: 8 }}
              >
                {dailyCumulativeData.length > 0 ? (
                  <div style={{ height: 280 }}>
                    <Line
                      data={dailyCumulativeData}
                      xField="day"
                      yField="amount"
                      smooth={true}
                      point={{
                        shapeField: (d: { isCurrentDay?: boolean }) => (d.isCurrentDay ? 'circle' : 'circle'),
                        sizeField: (d: { isCurrentDay?: boolean }) => (d.isCurrentDay ? 6 : 3),
                        colorField: (d: { isCurrentDay?: boolean }) => (d.isCurrentDay ? '#ff4d4f' : '#1677ff'),
                      }}
                      tooltip={{
                        items: [
                          (d: { day?: string; amount?: number; daily?: number; isCurrentDay?: boolean }) => ({
                            name: d.isCurrentDay ? `${d.day} (Today - Cumulative)` : `${d.day} (Cumulative)`,
                            value: `${formatWholeAmount(d.amount || 0)} (Daily: ${formatWholeAmount(d.daily || 0)})`,
                          }),
                        ],
                      }}
                      annotations={
                        currentDayInfo
                          ? [
                              {
                                type: 'lineX',
                                data: [currentDayInfo.dayLabel],
                                style: {
                                  stroke: '#ff4d4f',
                                  strokeWidth: 2,
                                  lineDash: [4, 4],
                                },
                                label: {
                                  text: `Today (${currentDayInfo.dayLabel})`,
                                  position: 'top',
                                  style: {
                                    fill: '#ff4d4f',
                                    fontWeight: 'bold',
                                    fontSize: 12,
                                  },
                                },
                              },
                            ]
                          : []
                      }
                      theme={isDarkMode ? 'dark' : 'light'}
                      axis={{
                        y: {
                          labelFormatter: (v: number) => formatWholeAmount(v),
                        },
                      }}
                    />
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: 50 }}>
                    <Text type="secondary">No cumulative data for this cycle.</Text>
                  </div>
                )}
              </Card>
            </Col>
          </Row>

          {/* Row 3: Budget Limits vs Actuals & Top Expenses */}
          <Row gutter={[16, 16]}>
            {/* Board Budget Limits vs Actuals Table */}
            <Col xs={24} lg={14}>
              <Card
                title={
                  <Space>
                    <WalletOutlined />
                    <span>Board Performance & Budget Limits</span>
                  </Space>
                }
                style={{ borderRadius: 8 }}
              >
                <Table
                  dataSource={data.bucket_breakdown}
                  rowKey="board_id"
                  pagination={false}
                  size="small"
                  columns={[
                    {
                      title: 'Board',
                      dataIndex: 'board_name',
                      key: 'board_name',
                      render: (name: string) => <Text strong>{name}</Text>,
                    },
                    {
                      title: 'Income',
                      dataIndex: 'income',
                      key: 'income',
                      align: 'right',
                      render: (val: number) => (
                        <Text style={{ color: token.colorSuccess }}>{formatWholeAmount(val)}</Text>
                      ),
                    },
                    {
                      title: 'Expenses',
                      dataIndex: 'expenses',
                      key: 'expenses',
                      align: 'right',
                      render: (val: number) => (
                        <Text style={{ color: token.colorError }}>{formatWholeAmount(val)}</Text>
                      ),
                    },
                    {
                      title: 'Allocated',
                      dataIndex: 'budget',
                      key: 'budget',
                      align: 'right',
                      render: (val: number) =>
                        val > 0 ? (
                          <Text>{formatWholeAmount(val)}</Text>
                        ) : (
                          <Text type="secondary">None</Text>
                        ),
                    },
                    {
                      title: 'Budget Used',
                      key: 'budget_utilization_pct',
                      width: 150,
                      render: (_, row) => {
                        if (row.budget <= 0) return <Text type="secondary">-</Text>;
                        const pct = row.budget_utilization_pct ?? 0;
                        let status: 'normal' | 'exception' | 'success' = 'normal';
                        if (pct > 100) status = 'exception';
                        else if (pct <= 80) status = 'success';
                        return (
                          <Progress
                            percent={Math.min(100, pct)}
                            status={status}
                            size="small"
                            format={() => `${pct}%`}
                          />
                        );
                      },
                    },
                  ]}
                />
              </Card>
            </Col>

            {/* Top Largest Expenses Driver */}
            <Col xs={24} lg={10}>
              <Card
                title={
                  <Space>
                    <ArrowDownOutlined style={{ color: token.colorError }} />
                    <span>Top Expense Outliers</span>
                  </Space>
                }
                style={{ borderRadius: 8 }}
              >
                <Table
                  dataSource={data.top_expenses}
                  rowKey="id"
                  pagination={{ pageSize: 5 }}
                  size="small"
                  columns={[
                    {
                      title: 'Item',
                      dataIndex: 'name',
                      key: 'name',
                      render: (text: string, row) => (
                        <div>
                          <Text strong>{text}</Text>
                          <div style={{ fontSize: 11 }}>
                            <Tag style={{ margin: 0, fontSize: 10 }}>{row.board_name}</Tag>{' '}
                            <Text type="secondary">{row.category_name}</Text>
                          </div>
                        </div>
                      ),
                    },
                    {
                      title: 'Date',
                      dataIndex: 'date',
                      key: 'date',
                      width: 90,
                      render: (d: string) => (
                        <Text type="secondary" style={{ fontSize: 12 }}>
                          {d}
                        </Text>
                      ),
                    },
                    {
                      title: 'Amount',
                      dataIndex: 'amount',
                      key: 'amount',
                      align: 'right',
                      width: 110,
                      render: (val: number) => (
                        <Text strong style={{ color: token.colorError }}>
                          {formatWholeAmount(val)}
                        </Text>
                      ),
                    },
                  ]}
                />
              </Card>
            </Col>
          </Row>
        </>
      ) : null}
    </div>
  );
};
