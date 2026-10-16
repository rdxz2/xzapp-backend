import React, { useRef, useState } from 'react';
import { Button, Card, DatePicker, Dropdown, Select, Space, Switch, Tooltip, Typography, theme } from 'antd';
import type { MenuProps } from 'antd';
import {
  DownloadOutlined,
  EditOutlined,
  EllipsisOutlined,
  LeftOutlined,
  PlusOutlined,
  RightOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Board } from '../../types';
import { exportBoardCsv, importBoardCsv } from '../../api';
import type { FeedbackApi } from '../../hooks/useFeedback';
import { useAmountMode } from '../../hooks/useAmountMode';

const { Text } = Typography;

// Income goes to the board's income category; positive rows elsewhere are allocations from it
const SAMPLE_CSV =
  'mob_date,trx_date,category,name,amount,note,is_paid\n' +
  '2026-10,2026-10-25,Income,Monthly Paycheck,10000000,October Salary,true\n' +
  '2026-10,2026-10-01,Groceries,Groceries budget,2000000,,true\n' +
  '2026-10,2026-10-03,Groceries,Supermarket,-150000,Weekly groceries,true\n' +
  '2026-10,2026-10-01,Utilities,Utilities budget,500000,,true\n' +
  '2026-10,2026-10-20,Utilities,Electric Bill,-350000,PLN electricity,false\n';

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

interface KanbanToolbarProps {
  boards: Board[];
  selectedBoardId: number | null;
  setSelectedBoardId: (id: number | null) => void;
  selectedMob: string;
  setSelectedMob: (mob: string | ((prev: string) => string)) => void;
  isMobile: boolean;
  message: FeedbackApi;
  onCreateBoard: () => void;
  onEditBoard: () => void;
  onImported: () => Promise<void>;
}

/** Top control card: board selector, board create/edit, MOB navigator, amount display toggle and CSV import/export. */
export const KanbanToolbar: React.FC<KanbanToolbarProps> = ({
  boards,
  selectedBoardId,
  setSelectedBoardId,
  selectedMob,
  setSelectedMob,
  isMobile,
  message,
  onCreateBoard,
  onEditBoard,
  onImported,
}) => {
  const { token } = theme.useToken();
  const { amountMode, setAmountMode } = useAmountMode();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importLoading, setImportLoading] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);

  const currentMob = dayjs().format('YYYY-MM');
  const size = isMobile ? 'small' : 'middle';
  const boardOptions = boards.map((b) => ({ label: b.name, value: b.id }));

  const shiftMob = (months: number) => {
    setSelectedMob((prev) => dayjs(prev, 'YYYY-MM').add(months, 'month').format('YYYY-MM'));
  };

  const downloadSampleCsv = () => {
    downloadBlob(new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' }), 'sample_transactions.csv');
    message.success('Downloaded sample CSV template');
  };

  const handleExport = async () => {
    if (!selectedBoardId) {
      message.warning('Please select a board before exporting');
      return;
    }
    setExportLoading(true);
    const hide = message.loading('Exporting transactions...', 0);
    try {
      const blob = await exportBoardCsv(selectedBoardId);
      const boardName = boards.find((b) => b.id === selectedBoardId)?.name || 'board';
      const boardSlug = boardName.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
      downloadBlob(blob, `${boardSlug}_transactions.csv`);
      message.success('Transactions exported successfully');
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to export transactions');
    } finally {
      hide();
      setExportLoading(false);
    }
  };

  const handleImport = async (file: File) => {
    if (!selectedBoardId) {
      message.warning('Please select a board before importing');
      return;
    }
    setImportLoading(true);
    try {
      const res = await importBoardCsv(selectedBoardId, file);
      message.success(res.message || `Successfully imported ${res.count} transactions!`);
      await onImported();
    } catch (err: unknown) {
      console.error(err);
      const anyErr = err as { response?: { data?: { error?: string; details?: string[] } } };
      const errorMsg = anyErr.response?.data?.error || 'Failed to import CSV';
      const details = anyErr.response?.data?.details;
      message.error(details && details.length > 0 ? `${errorMsg}: ${details.slice(0, 3).join('; ')}` : errorMsg);
    } finally {
      setImportLoading(false);
    }
  };

  const csvMenuItems: MenuProps['items'] = [
    {
      key: 'download-sample',
      icon: <DownloadOutlined />,
      label: 'Download Sample CSV',
      onClick: downloadSampleCsv,
    },
    {
      key: 'export-transactions',
      icon: <DownloadOutlined />,
      label: 'Export All Transactions',
      disabled: !selectedBoardId || exportLoading,
      onClick: handleExport,
    },
  ];

  const boardButtons = (
    <>
      <Tooltip title="Create new board">
        <Button size={size} icon={<PlusOutlined />} onClick={onCreateBoard} />
      </Tooltip>
      <Tooltip title="Edit board settings">
        <Button size={size} icon={<EditOutlined />} disabled={!selectedBoardId} onClick={onEditBoard} />
      </Tooltip>
    </>
  );

  const amountModeToggle = (
    <Tooltip title={amountMode === 'full' ? 'Showing full amounts' : 'Showing compact amounts'}>
      <Switch
        size={isMobile ? 'small' : 'default'}
        checkedChildren="1,234"
        unCheckedChildren="1.2K"
        checked={amountMode === 'full'}
        onChange={(checked) => setAmountMode(checked ? 'full' : 'compact')}
        aria-label="Toggle full amounts"
      />
    </Tooltip>
  );

  const mobNavigator = (
    <>
      <Button size={size} icon={<LeftOutlined />} onClick={() => shiftMob(-1)} aria-label="Previous Month" />
      <DatePicker
        size={size}
        picker="month"
        value={dayjs(selectedMob, 'YYYY-MM')}
        onChange={(date) => {
          if (date) setSelectedMob(date.format('YYYY-MM'));
        }}
        format="YYYY MMM"
        allowClear={false}
        style={isMobile ? { flex: 1, minWidth: 0, textAlign: 'center' } : { width: 130, textAlign: 'center' }}
      />
      <Button size={size} disabled={selectedMob === currentMob} onClick={() => setSelectedMob(currentMob)}>
        Current
      </Button>
      <Button size={size} icon={<RightOutlined />} onClick={() => shiftMob(1)} aria-label="Next Month" />
    </>
  );

  return (
    <Card
      size="small"
      style={{ marginBottom: isMobile ? 8 : 16 }}
      styles={{ body: { padding: isMobile ? '6px 10px' : '12px 16px' } }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) {
            await handleImport(file);
            e.target.value = '';
          }
        }}
      />

      {isMobile ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
          {/* Row 1: board selector, create/edit, CSV menu */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
            <Select
              size="small"
              style={{ flex: 1, minWidth: 0 }}
              value={selectedBoardId}
              onChange={(val) => setSelectedBoardId(val)}
              placeholder="Select board"
              options={boardOptions}
            />
            {boardButtons}
            {amountModeToggle}
            <Dropdown
              menu={{
                items: [
                  {
                    key: 'import-csv',
                    icon: <UploadOutlined />,
                    label: 'Import CSV',
                    disabled: !selectedBoardId || importLoading,
                    onClick: () => fileInputRef.current?.click(),
                  },
                  ...(csvMenuItems ?? []),
                ],
              }}
              placement="bottomRight"
            >
              <Button size="small" icon={<EllipsisOutlined />} aria-label="More options" />
            </Dropdown>
          </div>

          {/* Row 2: MOB navigator */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>{mobNavigator}</div>
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 16,
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <Space size={8} align="center">
              <Text strong style={{ fontSize: 13 }}>
                Board:
              </Text>
              <Select
                style={{ minWidth: 160 }}
                value={selectedBoardId}
                onChange={(val) => setSelectedBoardId(val)}
                placeholder="Select board"
                options={boardOptions}
              />
              {boardButtons}
            </Space>

            <div style={{ width: 1, height: 24, background: token.colorSplit }} />

            <Space size={6} align="center">
              <Text strong style={{ fontSize: 13 }}>
                MOB:
              </Text>
              {mobNavigator}
            </Space>
          </div>

          <Space size={12} align="center">
            {amountModeToggle}
            <Space.Compact>
              <Button
                icon={<UploadOutlined />}
                loading={importLoading}
                disabled={!selectedBoardId}
                onClick={() => fileInputRef.current?.click()}
              >
                Import
              </Button>
              <Dropdown menu={{ items: csvMenuItems }} placement="bottomRight">
                <Button icon={<EllipsisOutlined />} aria-label="More import options" />
              </Dropdown>
            </Space.Compact>
          </Space>
        </div>
      )}
    </Card>
  );
};
