import { useEffect, useState, useMemo } from 'react';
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
  message,
  theme as antdTheme,
} from 'antd';
import {
  AppstoreOutlined,
  PlusOutlined,
  BulbOutlined,
  BulbFilled,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { Board, BoardMobData } from './types';
import {
  getBoards,
  createBoard,
  getBoardMobData,
  createCategory,
  createTransaction,
  moveTransactionDate,
  deleteTransaction,
} from './api';
import { KanbanBoard } from './KanbanBoard';
import { StatsBanner } from './StatsBanner';

const { Header, Sider, Content } = Layout;
const { Title, Text } = Typography;

export function App() {
  const [isDarkMode, setIsDarkMode] = useState(false);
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
  const [isCreateCatModalOpen, setIsCreateCatModalOpen] = useState(false);

  const [boardForm] = Form.useForm();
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

  // Generate selectable MOB options: 12 months before and 6 months after current
  const mobOptions = useMemo(() => {
    const list: { label: string; value: string }[] = [];
    const current = dayjs();
    for (let i = -12; i <= 6; i++) {
      const m = current.add(i, 'month');
      list.push({
        label: m.format('YYYY MMM'),
        value: m.format('YYYY-MM'),
      });
    }
    return list;
  }, []);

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
    note: string
  ) => {
    try {
      await createTransaction({
        category: categoryId,
        date,
        name,
        amount,
        note,
      });
      message.success('Transaction added');
      await loadMobData();
    } catch (err: unknown) {
      console.error(err);
      message.error('Failed to add transaction');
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
    <ConfigProvider
      theme={{
        algorithm: isDarkMode
          ? antdTheme.darkAlgorithm
          : antdTheme.defaultAlgorithm,
      }}
    >
      <Layout style={{ minHeight: '100vh' }}>
        {/* Left Side Menu Bar */}
        <Sider
          width={260}
          theme={isDarkMode ? 'dark' : 'light'}
          style={{
            borderRight: isDarkMode ? '1px solid #303030' : '1px solid #f0f0f0',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <div style={{ padding: '20px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Title level={4} style={{ margin: 0 }}>
              Jajan
            </Title>
            <Switch
              checkedChildren={<BulbFilled />}
              unCheckedChildren={<BulbOutlined />}
              checked={isDarkMode}
              onChange={setIsDarkMode}
            />
          </div>

          <div style={{ padding: '0 16px 16px' }}>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
              Month of Book (MOB):
            </Text>
            <Select
              style={{ width: '100%' }}
              value={selectedMob}
              onChange={setSelectedMob}
              options={mobOptions}
            />
          </div>

          <div style={{ padding: '0 16px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              BOARDS / BUCKETS
            </Text>
            <Button
              type="text"
              size="small"
              icon={<PlusOutlined />}
              onClick={() => setIsCreateBoardModalOpen(true)}
            />
          </div>

          <Menu
            mode="inline"
            selectedKeys={selectedBoardId ? [String(selectedBoardId)] : []}
            onClick={({ key }) => setSelectedBoardId(Number(key))}
            items={boards.map((b) => ({
              key: String(b.id),
              icon: <AppstoreOutlined />,
              label: b.name,
            }))}
          />
        </Sider>

        {/* Main Content Area */}
        <Layout>
          <Header
            style={{
              padding: '16px 24px',
              height: 'auto',
              lineHeight: 'normal',
              background: isDarkMode ? '#141414' : '#fff',
              borderBottom: isDarkMode ? '1px solid #303030' : '1px solid #f0f0f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <Title level={4} style={{ margin: 0, lineHeight: 1.3 }}>
                {boardMobData ? boardMobData.board.name : 'Kanban Board'}
              </Title>
              {boardMobData && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  MOB: {boardMobData.mob} | Period: {boardMobData.period.start_date} to {boardMobData.period.end_date} (Reset day: {boardMobData.board.reset_day})
                </Text>
              )}
            </div>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setIsCreateBoardModalOpen(true)}
            >
              New Board
            </Button>
          </Header>

          <Content style={{ padding: 24, overflowY: 'auto' }}>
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
                  onMoveTransaction={handleMoveTransaction}
                  onDeleteTransaction={handleDeleteTransaction}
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
            <Radio.Group>
              <Radio value="income">Income (+)</Radio>
              <Radio value="expense">Expense (-)</Radio>
            </Radio.Group>
          </Form.Item>
        </Form>
      </Modal>
    </ConfigProvider>
  );
}

export default App;
