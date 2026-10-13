import { useEffect, useState, useRef } from 'react';
import {
  ConfigProvider,
  Layout,
  Menu,
  Typography,
  Switch,
  Select,
  Button,
  Modal,
  Form,
  Input,
  InputNumber,
  Radio,
  Spin,
  Avatar,
  DatePicker,
  Space,
  Tooltip,
  Dropdown,
  App as AntdApp,
  theme as antdTheme,
} from 'antd';
import {
  PlusOutlined,
  EditOutlined,
  BulbFilled,
  MoonOutlined,
  LeftOutlined,
  RightOutlined,
  UserOutlined,
  CalendarOutlined,
  UploadOutlined,
  DownloadOutlined,
  EllipsisOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Board, BoardMobData } from './types';
import {
  getBoards,
  createBoard,
  updateBoard,
  getBoardMobData,
  createCategory,
  updateCategory,
  deleteCategory,
  importBoardCsv,
  reorderCategories,
  createTransaction,
  updateTransaction,
  moveTransactionDate,
  deleteTransaction,
} from './api';
import { KanbanBoard } from './KanbanBoard';
import { StatsBanner } from './StatsBanner';

const { Header, Sider, Content } = Layout;
const { Title, Text } = Typography;

function MainContent({
  isDarkMode,
  setIsDarkMode,
}: {
  isDarkMode: boolean;
  setIsDarkMode: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const { message } = AntdApp.useApp();
  const [boards, setBoards] = useState<Board[]>([]);
  const [selectedBoardId, setSelectedBoardId] = useState<number | null>(null);
  const [selectedMob, setSelectedMob] = useState<string>(dayjs().format('YYYY-MM'));
  const [boardMobData, setBoardMobData] = useState<BoardMobData | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  // Buffer to retain input across '+' button clicks on different dates
  const [formBuffer, setFormBuffer] = useState<{
    name: string;
    amount: number | null;
    note: string;
  }>({ name: '', amount: null, note: '' });

  // Modals
  const [isCreateBoardModalOpen, setIsCreateBoardModalOpen] = useState(false);
  const [isEditBoardModalOpen, setIsEditBoardModalOpen] = useState(false);
  const [isCreateCatModalOpen, setIsCreateCatModalOpen] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [boardForm] = Form.useForm();
  const [editBoardForm] = Form.useForm();
  const [catForm] = Form.useForm();

  // Load Boards on initial mount
  const loadBoards = async () => {
    try {
      setLoading(true);
      const data = await getBoards();
      setBoards(data);
      if (data.length > 0) {
        if (!selectedBoardId || !data.some((b) => b.id === selectedBoardId)) {
          setSelectedBoardId(data[0].id);
        }
      } else {
        // Automatically open Create Board modal if no boards exist
        setIsCreateBoardModalOpen(true);
      }
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to load boards');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBoards();
  }, []);

  // Load Board MOB Data whenever board or MOB changes
  const loadMobData = async () => {
    if (!selectedBoardId) return;
    try {
      setLoading(true);
      const data = await getBoardMobData(selectedBoardId, selectedMob);
      setBoardMobData(data);
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to load board month data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedBoardId) {
      loadMobData();
    }
  }, [selectedBoardId, selectedMob]);

  const handlePrevMob = () => {
    setSelectedMob((prev) => dayjs(prev, 'YYYY-MM').subtract(1, 'month').format('YYYY-MM'));
  };

  const handleNextMob = () => {
    setSelectedMob((prev) => dayjs(prev, 'YYYY-MM').add(1, 'month').format('YYYY-MM'));
  };

  // Handlers
  const handleCreateBoard = async (values: {
    name: string;
    reset_day: number;
    initial_starting_balance?: number;
  }) => {
    try {
      const newBoard = await createBoard({
        name: values.name,
        reset_day: values.reset_day,
        initial_starting_balance: values.initial_starting_balance || 0,
      });
      message.success(`Board "${newBoard.name}" created!`);
      setIsCreateBoardModalOpen(false);
      boardForm.resetFields();
      await loadBoards();
      setSelectedBoardId(newBoard.id);
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to create board');
    }
  };

  const handleOpenEditBoard = () => {
    const currentBoard = boards.find((b) => b.id === selectedBoardId);
    if (!currentBoard) return;
    editBoardForm.setFieldsValue({
      name: currentBoard.name,
      reset_day: currentBoard.reset_day,
      initial_starting_balance: parseFloat(currentBoard.initial_starting_balance) || 0,
    });
    setIsEditBoardModalOpen(true);
  };

  const handleEditBoard = async (values: {
    name: string;
    reset_day: number;
    initial_starting_balance?: number;
  }) => {
    if (!selectedBoardId) return;
    try {
      const updated = await updateBoard(selectedBoardId, {
        name: values.name,
        reset_day: values.reset_day,
        initial_starting_balance: values.initial_starting_balance ?? 0,
      });
      message.success(`Bucket "${updated.name}" updated!`);
      setIsEditBoardModalOpen(false);
      await loadBoards();
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update bucket');
    }
  };

  const handleCreateCategory = async (values: {
    name: string;
    category_type: 'income' | 'expense';
  }) => {
    if (!selectedBoardId) return;
    try {
      await createCategory({
        board: selectedBoardId,
        name: values.name,
        category_type: values.category_type,
      });
      message.success(`Category "${values.name}" created!`);
      setIsCreateCatModalOpen(false);
      catForm.resetFields();
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to create category');
    }
  };

  const handleAddTransaction = async (
    categoryId: number,
    date: string,
    name: string,
    amount: number,
    note: string,
    type?: 'income' | 'expense'
  ) => {
    try {
      await createTransaction({
        category: categoryId,
        date,
        name,
        amount,
        note,
        type,
      });
      message.success('Transaction added');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to add transaction');
    }
  };

  const handleEditTransaction = async (
    txId: number,
    data: {
      name: string;
      amount: number;
      note?: string;
      type?: 'income' | 'expense';
    }
  ) => {
    try {
      await updateTransaction(txId, data);
      message.success('Transaction updated');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update transaction');
    }
  };

  const handleMoveTransaction = async (txId: number, targetDate: string) => {
    try {
      await moveTransactionDate(txId, targetDate);
      message.success('Transaction moved');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to move transaction');
    }
  };

  const handleDeleteCategory = async (catId: number) => {
    try {
      await deleteCategory(catId);
      message.success('Category deleted');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to delete category');
    }
  };

  const handleUpdateCategory = async (
    catId: number,
    data: { name: string; category_type?: 'income' | 'expense' }
  ) => {
    // Optimistically update
    if (boardMobData) {
      setBoardMobData({
        ...boardMobData,
        categories: boardMobData.categories.map((c) =>
          c.id === catId ? { ...c, ...data } : c
        ),
      });
    }

    try {
      await updateCategory(catId, data);
      message.success('Category updated');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to update category');
      await loadMobData();
    }
  };

  const downloadSampleCsv = () => {
    const sampleContent =
      'trx_date,category,name,amount,note\n' +
      '2026-10-01,Groceries,Supermarket,-150000,Weekly groceries\n' +
      '2026-10-02,Salary,Monthly Paycheck,10000000,October Salary\n' +
      '2026-10-03,Groceries,Refund,20000,Returned damaged item\n' +
      '2026-10-04,Utilities,Electric Bill,-350000,PLN electricity\n';
    const blob = new Blob([sampleContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'sample_transactions.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    message.success('Downloaded sample CSV template');
  };

  const handleImportBoardCsv = async (file: File) => {
    if (!selectedBoardId) {
      message.warning('Please select a board before importing');
      return;
    }
    setImportLoading(true);
    try {
      const res = await importBoardCsv(selectedBoardId, file);
      message.success(res.message || `Successfully imported ${res.count} transactions!`);
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      const anyErr = err as { response?: { data?: { error?: string; details?: string[] } } };
      const errorMsg = anyErr.response?.data?.error || 'Failed to import CSV';
      const details = anyErr.response?.data?.details;
      if (details && details.length > 0) {
        message.error(`${errorMsg}: ${details.slice(0, 3).join('; ')}`);
      } else {
        message.error(errorMsg);
      }
    } finally {
      setImportLoading(false);
    }
  };

  const handleReorderCategories = async (categoryIds: number[]) => {
    // Optimistically update local boardMobData state
    if (boardMobData) {
      const catMap = new Map(boardMobData.categories.map((c) => [c.id, c]));
      const reordered = categoryIds
        .map((id) => catMap.get(id))
        .filter((c): c is typeof boardMobData.categories[0] => !!c);
      setBoardMobData({
        ...boardMobData,
        categories: reordered,
      });
    }

    try {
      await reorderCategories(categoryIds);
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to save category order');
      await loadMobData();
    }
  };

  const handleDeleteTransaction = async (txId: number) => {
    try {
      await deleteTransaction(txId);
      message.success('Transaction deleted');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to delete transaction');
    }
  };

  return (
    <>
      <Layout style={{ height: '100vh', maxHeight: '100vh', overflow: 'hidden', colorScheme: isDarkMode ? 'dark' : 'light' }}>
        {/* Left Side Menu Bar */}
        <Sider
          width={240}
          theme={isDarkMode ? 'dark' : 'light'}
          style={{
            background: isDarkMode ? '#141414' : '#ffffff',
            borderRight: isDarkMode ? '1px solid #303030' : '1px solid #f0f0f0',
            height: '100vh',
            maxHeight: '100vh',
          }}
          className="app-sider"
        >
          {/* Brand Header */}
          <div
            style={{
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: isDarkMode ? '1px solid #262626' : '1px solid #f5f5f5',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: '#1677ff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 16,
                }}
              >
                J
              </div>
              <div>
                <Title level={4} style={{ margin: 0, fontSize: 16, lineHeight: 1.2 }}>
                  Jajan
                </Title>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  Expense Tracker
                </Text>
              </div>
            </div>
            <Switch
              checkedChildren={<BulbFilled />}
              unCheckedChildren={<MoonOutlined />}
              checked={isDarkMode}
              onChange={setIsDarkMode}
            />
          </div>

          {/* Navigation Menu */}
          <div style={{ flex: 1, padding: '12px 8px', overflowY: 'auto' }}>
            <div style={{ padding: '4px 12px 8px' }}>
              <Text type="secondary" style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.5, textTransform: 'uppercase' }}>
                Menu
              </Text>
            </div>
            <Menu
              mode="inline"
              selectedKeys={['monthly-tracking']}
              style={{ borderRight: 0 }}
              items={[
                {
                  key: 'monthly-tracking',
                  icon: <CalendarOutlined />,
                  label: <a href="/" style={{ color: 'inherit' }}>Monthly tracking</a>,
                },
              ]}
            />
          </div>

          {/* User Profile Section at bottom */}
          <div
            style={{
              padding: '14px 16px',
              borderTop: isDarkMode ? '1px solid #262626' : '1px solid #f0f0f0',
              background: isDarkMode ? '#1a1a1a' : '#fafafa',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, overflow: 'hidden' }}>
              <Avatar
                size="default"
                icon={<UserOutlined />}
                style={{ backgroundColor: '#1677ff', flexShrink: 0 }}
              />
              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                <Text strong ellipsis style={{ fontSize: 13, lineHeight: 1.3 }}>
                  Demo User
                </Text>
                <Text type="secondary" ellipsis style={{ fontSize: 11 }}>
                  Free plan
                </Text>
              </div>
            </div>
            {/* Future sign out button placement */}
            <Tooltip title="Sign out (available with login feature)">
              <Button type="text" size="small" disabled style={{ fontSize: 12 }}>
                Sign out
              </Button>
            </Tooltip>
          </div>
        </Sider>

        {/* Main Content Area */}
        <Layout style={{ height: '100vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <Header
            style={{
              padding: '12px 24px',
              height: 'auto',
              lineHeight: 'normal',
              background: isDarkMode ? '#141414' : '#fff',
              borderBottom: isDarkMode ? '1px solid #303030' : '1px solid #f0f0f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 16,
              flexShrink: 0,
              position: 'sticky',
              top: 0,
              zIndex: 10,
            }}
          >
            {/* Left Controls: Board / Bucket Selector & MOB Navigator */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
              {/* Board / Bucket Selector */}
              <Space size={8} align="center">
                <Text strong style={{ fontSize: 13 }}>
                  Bucket:
                </Text>
                <Select
                  style={{ minWidth: 160 }}
                  value={selectedBoardId}
                  onChange={(val) => setSelectedBoardId(val)}
                  placeholder="Select bucket"
                  options={boards.map((b) => ({
                    label: b.name,
                    value: b.id,
                  }))}
                />
                <Tooltip title="Create new bucket / board">
                  <Button
                    icon={<PlusOutlined />}
                    onClick={() => setIsCreateBoardModalOpen(true)}
                  />
                </Tooltip>
                <Tooltip title="Edit bucket settings">
                  <Button
                    icon={<EditOutlined />}
                    disabled={!selectedBoardId}
                    onClick={handleOpenEditBoard}
                  />
                </Tooltip>
              </Space>

              <div
                style={{
                  width: 1,
                  height: 24,
                  background: isDarkMode ? '#303030' : '#e8e8e8',
                }}
              />

              {/* Month of Book (MOB) Pagination-style Selector */}
              <Space size={6} align="center">
                <Text strong style={{ fontSize: 13 }}>
                  MOB:
                </Text>
                <Button
                  size="middle"
                  icon={<LeftOutlined />}
                  onClick={handlePrevMob}
                  aria-label="Previous Month"
                />
                <DatePicker
                  picker="month"
                  value={dayjs(selectedMob, 'YYYY-MM')}
                  onChange={(date) => {
                    if (date) {
                      setSelectedMob(date.format('YYYY-MM'));
                    }
                  }}
                  format="YYYY MMM"
                  allowClear={false}
                  style={{ width: 130, textAlign: 'center' }}
                />
                <Button
                  size="middle"
                  icon={<RightOutlined />}
                  onClick={handleNextMob}
                  aria-label="Next Month"
                />
                <Button
                  size="middle"
                  disabled={selectedMob === dayjs().format('YYYY-MM')}
                  onClick={() => setSelectedMob(dayjs().format('YYYY-MM'))}
                >
                  Current
                </Button>
              </Space>
            </div>

            {/* Right Controls: Reset Day / Cycle info & Import Button */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              {boardMobData && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Period: <span style={{ fontWeight: 500 }}>{boardMobData.period.start_date}</span> to{' '}
                  <span style={{ fontWeight: 500 }}>{boardMobData.period.end_date}</span> (Reset day: {boardMobData.board.reset_day})
                </Text>
              )}

              {/* Hidden file input for CSV import */}
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) {
                    await handleImportBoardCsv(file);
                    e.target.value = '';
                  }
                }}
              />

              {/* Ant Design Multiple Button for Import */}
              <Space.Compact>
                <Button
                  icon={<UploadOutlined />}
                  loading={importLoading}
                  disabled={!selectedBoardId}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Import
                </Button>
                <Dropdown
                  menu={{
                    items: [
                      {
                        key: 'download-sample',
                        icon: <DownloadOutlined />,
                        label: 'Download Sample CSV',
                        onClick: downloadSampleCsv,
                      },
                    ],
                  }}
                  placement="bottomRight"
                >
                  <Button icon={<EllipsisOutlined />} aria-label="More import options" />
                </Dropdown>
              </Space.Compact>
            </div>
          </Header>

          <Content style={{ padding: 24, overflowY: 'auto', flex: 1 }}>
            {loading && !boardMobData ? (
              <div style={{ textAlign: 'center', padding: 50 }}>
                <Spin size="large" />
              </div>
            ) : boardMobData ? (
              <>
                {/* Stats and Insights Banner */}
                <StatsBanner stats={boardMobData.stats} />

                {/* Kanban Board */}
                <KanbanBoard
                  categories={boardMobData.categories}
                  dates={boardMobData.period.dates}
                  onAddTransaction={handleAddTransaction}
                  onEditTransaction={handleEditTransaction}
                  onMoveTransaction={handleMoveTransaction}
                  onDeleteTransaction={handleDeleteTransaction}
                  onDeleteCategory={handleDeleteCategory}
                  onUpdateCategory={handleUpdateCategory}
                  onReorderCategories={handleReorderCategories}
                  onAddCategoryClick={() => setIsCreateCatModalOpen(true)}
                  formBuffer={formBuffer}
                  setFormBuffer={setFormBuffer}
                />
              </>
            ) : (
              <div style={{ textAlign: 'center', padding: 50 }}>
                <Text type="secondary">No board selected. Please create or select a board.</Text>
              </div>
            )}
          </Content>
        </Layout>
      </Layout>

      {/* Modal: Create Board */}
      <Modal
        title="Create New Board"
        open={isCreateBoardModalOpen}
        onCancel={() => {
          setIsCreateBoardModalOpen(false);
          boardForm.resetFields();
        }}
        onOk={() => boardForm.submit()}
      >
        <Form
          form={boardForm}
          layout="vertical"
          initialValues={{ reset_day: 25, initial_starting_balance: 0 }}
          onFinish={handleCreateBoard}
        >
          <Form.Item
            name="name"
            label="Board Name"
            rules={[{ required: true, message: 'Please enter board name' }]}
          >
            <Input placeholder="e.g. Monthly Budget, Jajan Bulanan" />
          </Form.Item>

          <Form.Item
            name="reset_day"
            label="MOB Reset Day (1-28)"
            extra="Day of month when the cycle starts. E.g. 25 means 25 Jan - 24 Feb is Feb MOB."
            rules={[{ required: true, message: 'Please enter reset day' }]}
          >
            <InputNumber min={1} max={28} style={{ width: '100%' }} />
          </Form.Item>

          <Form.Item
            name="initial_starting_balance"
            label="Initial Starting Balance (Optional)"
            extra="Starting balance for the very first MOB to support ledger chaining (defaults to 0.00)."
          >
            <InputNumber
              style={{ width: '100%' }}
              step={1000}
              placeholder="0.00"
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal: Edit Board / Bucket */}
      <Modal
        title="Edit Bucket"
        open={isEditBoardModalOpen}
        onCancel={() => {
          setIsEditBoardModalOpen(false);
          editBoardForm.resetFields();
        }}
        onOk={() => editBoardForm.submit()}
      >
        <Form
          form={editBoardForm}
          layout="vertical"
          onFinish={handleEditBoard}
        >
          <Form.Item
            name="name"
            label="Bucket Name"
            rules={[{ required: true, message: 'Please enter bucket name' }]}
          >
            <Input placeholder="e.g. Monthly Budget, Jajan Bulanan" />
          </Form.Item>

          <Form.Item
            name="reset_day"
            label="MOB Reset Day (1-28)"
            extra="Day of month when the cycle starts. E.g. 25 means 25 Jan - 24 Feb is Feb MOB."
            rules={[{ required: true, message: 'Please enter reset day' }]}
          >
            <InputNumber min={1} max={28} style={{ width: '100%' }} />
          </Form.Item>

          <Form.Item
            name="initial_starting_balance"
            label="Initial Starting Balance"
            extra="Starting balance for the very first MOB to support ledger chaining."
          >
            <InputNumber
              style={{ width: '100%' }}
              step={1000}
              placeholder="0.00"
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal: Create Category */}
      <Modal
        title="Add Category"
        open={isCreateCatModalOpen}
        onCancel={() => {
          setIsCreateCatModalOpen(false);
          catForm.resetFields();
        }}
        onOk={() => catForm.submit()}
      >
        <Form
          form={catForm}
          layout="vertical"
          initialValues={{ category_type: 'expense' }}
          onFinish={handleCreateCategory}
        >
          <Form.Item
            name="name"
            label="Category Name"
            rules={[{ required: true, message: 'Please enter category name' }]}
          >
            <Input placeholder="e.g. Food, Groceries, Savings" />
          </Form.Item>

          <Form.Item
            name="category_type"
            label="Category Type"
            rules={[{ required: true }]}
          >
            <Radio.Group
              buttonStyle="solid"
              optionType="button"
              style={{ width: '100%', display: 'flex' }}
            >
              <Radio.Button value="expense" style={{ flex: 1, textAlign: 'center' }}>
                Expense (-)
              </Radio.Button>
              <Radio.Button value="income" style={{ flex: 1, textAlign: 'center' }}>
                Income (+)
              </Radio.Button>
            </Radio.Group>
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}

export function App() {
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', isDarkMode ? 'dark' : 'light');
    document.documentElement.style.colorScheme = isDarkMode ? 'dark' : 'light';
    try {
      localStorage.setItem('theme', isDarkMode ? 'dark' : 'light');
    } catch (err) {
      console.error(err);
    }
  }, [isDarkMode]);

  return (
    <ConfigProvider
      theme={{
        algorithm: isDarkMode
          ? antdTheme.darkAlgorithm
          : antdTheme.defaultAlgorithm,
        components: {
          Layout: {
            siderBg: isDarkMode ? '#141414' : '#ffffff',
            lightSiderBg: '#ffffff',
          },
          Menu: {
            darkItemBg: '#141414',
            darkSubMenuItemBg: '#141414',
          },
        },
      }}
    >
      <AntdApp>
        <MainContent isDarkMode={isDarkMode} setIsDarkMode={setIsDarkMode} />
      </AntdApp>
    </ConfigProvider>
  );
}

export default App;
