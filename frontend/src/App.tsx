import { useEffect, useRef, useState, useCallback } from 'react';
import {
  ConfigProvider,
  Layout,
  Menu,
  Typography,
  Avatar,
  Tooltip,
  Button,
  Result,
  Drawer,
  Grid,
  Badge,
  App as AntdApp,
  theme as antdTheme,
  type ButtonProps,
  message as antdStaticMessage,
} from 'antd';
import {
  BulbFilled,
  MoonOutlined,
  UserOutlined,
  CalendarOutlined,
  BarChartOutlined,
  MenuOutlined,
  SettingOutlined,
  LogoutOutlined,
  AlertOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
} from '@ant-design/icons';
import type { Board } from './types';
import { getAttention, getBoards } from './api';
import { MonthlyTransactions } from './pages/MonthlyTransactions';
import { Attention } from './pages/Attention';
import { Dashboard } from './pages/Dashboard';
import { Settings } from './pages/Settings';
import { SettingsProvider } from './components/SettingsProvider';
import { AmountModeProvider } from './components/AmountModeProvider';
import { useFeedback } from './hooks/useFeedback';
import {
  defaultMob,
  getLastBoardId,
  isTransactionsPath,
  parseTransactionsPath,
  transactionsPath,
} from './utils/transactionsLocation';

antdStaticMessage.config({
  top: 72,
  maxCount: 3,
});

const { Sider, Content, Header } = Layout;
const { Title, Text } = Typography;
const { useBreakpoint } = Grid;

type Route = 'transactions' | 'attention' | 'dashboard' | 'settings';

const SIDER_WIDTH = 240;
const SIDER_COLLAPSED_WIDTH = 80;

// Per-device memory of the collapsed desktop sidebar; storage can be unavailable, so access is guarded
const SIDER_COLLAPSED_KEY = 'app.siderCollapsed';
const readSiderCollapsed = () => {
  try {
    return localStorage.getItem(SIDER_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
};
const writeSiderCollapsed = (collapsed: boolean) => {
  try {
    localStorage.setItem(SIDER_COLLAPSED_KEY, String(collapsed));
  } catch (err) {
    console.error(err);
  }
};

interface SidebarContentProps {
  isDarkMode: boolean;
  setIsDarkMode: React.Dispatch<React.SetStateAction<boolean>>;
  currentRoute: Route | 'not_found';
  onNavigate: (route: Route) => void;
  onCloseDrawer?: () => void;
  /** Actionable items of the needs-attention inbox (badge on its menu item) */
  attentionCount: number;
  /** Desktop sidebar collapsed to icons; the toggle is shown only when `onToggleCollapsed` is given */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

function SidebarContent({
  isDarkMode,
  setIsDarkMode,
  currentRoute,
  onNavigate,
  onCloseDrawer,
  attentionCount,
  collapsed = false,
  onToggleCollapsed,
}: SidebarContentProps) {
  const sidebarActions: (ButtonProps & { key: string; title: string })[] = [
    {
      key: 'theme',
      title: isDarkMode ? 'Light mode' : 'Dark mode',
      icon: isDarkMode ? <BulbFilled /> : <MoonOutlined />,
      'aria-label': isDarkMode ? 'Switch to light mode' : 'Switch to dark mode',
      onClick: () => setIsDarkMode((dark) => !dark),
    },
    {
      key: 'settings',
      title: 'Settings',
      icon: <SettingOutlined />,
      'aria-label': 'Settings',
      color: currentRoute === 'settings' ? 'primary' : 'default',
      onClick: () => {
        onNavigate('settings');
        onCloseDrawer?.();
      },
    },
    {
      key: 'signout',
      title: 'Sign out (coming soon)',
      icon: <LogoutOutlined />,
      'aria-label': 'Sign out',
      disabled: true,
    },
    ...(onToggleCollapsed
      ? [
          {
            key: 'collapse',
            title: collapsed ? 'Expand sidebar' : 'Collapse sidebar',
            icon: collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />,
            'aria-label': collapsed ? 'Expand sidebar' : 'Collapse sidebar',
            'aria-expanded': !collapsed,
            onClick: onToggleCollapsed,
          },
        ]
      : []),
  ];

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        width: '100%',
        background: isDarkMode ? '#141414' : '#ffffff',
      }}
    >
      {/* Brand Header */}
      <div
        style={{
          padding: collapsed ? '16px 0' : '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'flex-start',
          borderBottom: isDarkMode ? '1px solid #262626' : '1px solid #f5f5f5',
        }}
      >
        <div
          style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
          onClick={() => {
            onNavigate('transactions');
            onCloseDrawer?.();
          }}
        >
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
          {!collapsed && (
            <div>
              <Title level={4} style={{ margin: 0, fontSize: 16, lineHeight: 1.2 }}>
                Jajan
              </Title>
              <Text type="secondary" style={{ fontSize: 11 }}>
                Expense Tracker
              </Text>
            </div>
          )}
        </div>
      </div>

      {/* Navigation Menu */}
      <div style={{ flex: 1, padding: collapsed ? '12px 0' : '12px 8px', overflowY: 'auto', overflowX: 'hidden' }}>
        {!collapsed && (
          <div style={{ padding: '4px 12px 8px' }}>
            <Text
              type="secondary"
              style={{
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: 0.5,
                textTransform: 'uppercase',
              }}
            >
              Menu
            </Text>
          </div>
        )}
        <Menu
          mode="inline"
          inlineCollapsed={collapsed}
          selectedKeys={[currentRoute]}
          onSelect={({ key }) => {
            onNavigate(key as Route);
            onCloseDrawer?.();
          }}
          style={{ borderRight: 0 }}
          items={[
            {
              key: 'transactions',
              icon: <CalendarOutlined />,
              label: 'Monthly Transactions',
            },
            {
              key: 'attention',
              // Collapsed, the label (and its badge) is hidden, so a dot on the icon flags pending items
              icon: collapsed ? (
                <Badge dot={attentionCount > 0} size="small">
                  <AlertOutlined />
                </Badge>
              ) : (
                <AlertOutlined />
              ),
              label: (
                <span style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  Needs attention
                  <Badge count={attentionCount} size="small" overflowCount={99} />
                </span>
              ),
            },
            {
              key: 'dashboard',
              icon: <BarChartOutlined />,
              label: 'Dashboard',
            },
          ]}
        />
      </div>

      {/* Sidebar profile section at bottom */}
      <div
        style={{
          padding: collapsed ? '14px 8px' : '14px 16px',
          borderTop: isDarkMode ? '1px solid #262626' : '1px solid #f0f0f0',
          background: isDarkMode ? '#1a1a1a' : '#fafafa',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'flex-start',
            gap: 10,
            minWidth: 0,
            overflow: 'hidden',
          }}
        >
          <Avatar
            size="default"
            icon={<UserOutlined />}
            style={{ backgroundColor: '#1677ff', flexShrink: 0 }}
          />
          {!collapsed && (
            <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
              <Text strong ellipsis style={{ fontSize: 13, lineHeight: 1.3 }}>
                Demo User
              </Text>
              <Text type="secondary" ellipsis style={{ fontSize: 11 }}>
                Free plan
              </Text>
            </div>
          )}
        </div>
        {/* Actions under the user information: one row, or one column when collapsed */}
        <div
          style={{
            display: 'flex',
            flexDirection: collapsed ? 'column' : 'row',
            alignItems: 'stretch',
            gap: collapsed ? 4 : 8,
          }}
        >
          {sidebarActions.map(({ key, title, ...button }) => (
            <Tooltip key={key} title={title} placement={collapsed ? 'right' : 'top'}>
              <Button
                variant="text"
                color="default"
                {...button}
                block={collapsed}
                style={{ flex: collapsed ? undefined : 1 }}
              />
            </Tooltip>
          ))}
        </div>
      </div>
    </div>
  );
}

function MainLayout({
  isDarkMode,
  setIsDarkMode,
}: {
  isDarkMode: boolean;
  setIsDarkMode: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const message = useFeedback();
  const screens = useBreakpoint();
  const isMobile = screens.md === false;
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [siderCollapsed, setSiderCollapsed] = useState(readSiderCollapsed);
  const toggleSiderCollapsed = () => {
    writeSiderCollapsed(!siderCollapsed);
    setSiderCollapsed(!siderCollapsed);
  };

  // Simple router based on window.location.pathname
  const getCurrentRoute = (): Route | 'not_found' => {
    const path = window.location.pathname;
    if (isTransactionsPath(path)) {
      return 'transactions';
    }
    if (path === '/attention') {
      return 'attention';
    }
    if (path === '/dashboard') {
      return 'dashboard';
    }
    if (path === '/settings') {
      return 'settings';
    }
    return 'not_found';
  };

  const [currentRoute, setCurrentRoute] = useState<Route | 'not_found'>(getCurrentRoute);
  const [boards, setBoards] = useState<Board[]>([]);
  // Initial board/month come from the URL (`/transactions/<boardId>/<mob>`), else the last viewed ones on this
  // device
  const [selectedBoardId, setSelectedBoardId] = useState<number | null>(
    () => parseTransactionsPath(window.location.pathname)?.boardId ?? getLastBoardId()
  );
  const [selectedMob, setSelectedMob] = useState<string>(() => {
    const fromUrl = parseTransactionsPath(window.location.pathname);
    return fromUrl?.mob ?? defaultMob(fromUrl?.boardId ?? getLastBoardId());
  });
  // Only pass a board that exists (the URL or storage may name a deleted one); falls back to the first board
  const activeBoardId = boards.some((b) => b.id === selectedBoardId) ? selectedBoardId : (boards[0]?.id ?? null);
  // Set when the next URL sync should replace the history entry instead of pushing one
  const replaceUrlRef = useRef(false);

  // Sync route and board/month selection from the URL on browser back/forward
  useEffect(() => {
    const handlePopState = () => {
      setCurrentRoute(getCurrentRoute());
      const fromUrl = parseTransactionsPath(window.location.pathname);
      if (fromUrl) {
        if (fromUrl.boardId) setSelectedBoardId(fromUrl.boardId);
        if (fromUrl.mob) setSelectedMob(fromUrl.mob);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Keep the URL on the selected board and month. Incomplete, invalid or legacy URLs (`/`, `/transactions`,
  // `/transactions/kanban/...`, `/kanban/...`, unknown board, malformed month) and redirects replace the
  // history entry; user navigation pushes one.
  useEffect(() => {
    if (currentRoute !== 'transactions' || !activeBoardId) return;
    const target = transactionsPath(activeBoardId, selectedMob);
    const path = window.location.pathname;
    const replace = replaceUrlRef.current;
    replaceUrlRef.current = false;
    if (path === target) return;
    const fromUrl = parseTransactionsPath(path);
    const urlWasValid =
      !!fromUrl?.mob &&
      boards.some((b) => b.id === fromUrl.boardId) &&
      path === transactionsPath(fromUrl.boardId as number, fromUrl.mob);
    if (replace || !urlWasValid) {
      window.history.replaceState({}, '', target);
    } else {
      window.history.pushState({}, '', target);
    }
  }, [currentRoute, activeBoardId, selectedMob, boards]);

  const replaceSelectedMob = useCallback((mob: string) => {
    replaceUrlRef.current = true;
    setSelectedMob(mob);
  }, []);

  // Needs-attention count for the sidebar badge: fetched on every page change, when the window regains focus
  // and after something was settled
  const [attentionCount, setAttentionCount] = useState(0);
  const [attentionRefresh, setAttentionRefresh] = useState(0);
  const refreshAttention = useCallback(() => setAttentionRefresh((n) => n + 1), []);
  useEffect(() => {
    let ignore = false;
    getAttention()
      .then((data) => {
        if (!ignore) setAttentionCount(data.count);
      })
      .catch((err: unknown) => console.error(err));
    return () => {
      ignore = true;
    };
  }, [currentRoute, attentionRefresh]);
  useEffect(() => {
    window.addEventListener('focus', refreshAttention);
    return () => window.removeEventListener('focus', refreshAttention);
  }, [refreshAttention]);

  // Month opened from the needs-attention page; its review opens once it is on screen
  const [reviewRequest, setReviewRequest] = useState<{ boardId: number; mob: string } | null>(null);
  const clearReviewRequest = useCallback(() => setReviewRequest(null), []);
  const openMonth = (boardId: number, mob: string, review = false) => {
    setSelectedBoardId(boardId);
    setSelectedMob(mob);
    setReviewRequest(review ? { boardId, mob } : null);
    window.history.pushState({}, '', transactionsPath(boardId, mob));
    setCurrentRoute('transactions');
  };

  const navigateTo = (route: Route) => {
    const targetPath =
      route === 'transactions' && activeBoardId
        ? transactionsPath(activeBoardId, selectedMob)
        : `/${route}`;
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setCurrentRoute(route);
    setReviewRequest(null);
  };

  // Load Boards
  const applyBoards = useCallback((data: Board[]) => {
    setBoards(data);
    if (data.length > 0) {
      setSelectedBoardId((prev) => {
        if (!prev || !data.some((b) => b.id === prev)) {
          return data[0].id;
        }
        return prev;
      });
    }
  }, []);

  const handleLoadBoardsError = useCallback((err: unknown) => {
    console.error(err);
    message.error('Failed to load boards');
  }, [message]);

  const loadBoards = useCallback(async () => {
    try {
      applyBoards(await getBoards());
    } catch (err: unknown) {
      handleLoadBoardsError(err);
    }
  }, [applyBoards, handleLoadBoardsError]);

  // Initial load (fetched inline so setState only runs in the async callback)
  useEffect(() => {
    getBoards().then(applyBoards).catch(handleLoadBoardsError);
  }, [applyBoards, handleLoadBoardsError]);

  return (
    <Layout
      style={{
        height: '100dvh',
        maxHeight: '100dvh',
        overflow: 'hidden',
        colorScheme: isDarkMode ? 'dark' : 'light',
      }}
    >
      {/* Desktop Left Side Menu Bar */}
      <Sider
        width={SIDER_WIDTH}
        collapsible
        collapsed={siderCollapsed}
        collapsedWidth={SIDER_COLLAPSED_WIDTH}
        trigger={null}
        theme={isDarkMode ? 'dark' : 'light'}
        style={{
          background: isDarkMode ? '#141414' : '#ffffff',
          borderRight: isDarkMode ? '1px solid #303030' : '1px solid #f0f0f0',
          height: '100vh',
          maxHeight: '100vh',
        }}
        className="app-sider app-desktop-sider"
      >
        <SidebarContent
          isDarkMode={isDarkMode}
          setIsDarkMode={setIsDarkMode}
          currentRoute={currentRoute}
          onNavigate={navigateTo}
          attentionCount={attentionCount}
          collapsed={siderCollapsed}
          onToggleCollapsed={toggleSiderCollapsed}
        />
      </Sider>

      {/* Mobile Off-Canvas Drawer */}
      <Drawer
        open={mobileDrawerOpen}
        onClose={() => setMobileDrawerOpen(false)}
        placement="left"
        size={260}
        closable={false}
        styles={{
          body: {
            padding: 0,
            overflow: 'hidden',
            background: isDarkMode ? '#141414' : '#ffffff',
          },
        }}
      >
        <SidebarContent
          isDarkMode={isDarkMode}
          setIsDarkMode={setIsDarkMode}
          currentRoute={currentRoute}
          onNavigate={navigateTo}
          onCloseDrawer={() => setMobileDrawerOpen(false)}
          attentionCount={attentionCount}
        />
      </Drawer>

      {/* Main Content Area */}
      <Layout style={{ height: '100dvh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {/* Mobile Top Header (hidden on desktop via CSS & responsive state) */}
        <Header
          className="app-mobile-header"
          style={{
            height: 52,
            padding: '0 12px 0 8px',
            lineHeight: '52px',
            background: isDarkMode ? '#141414' : '#ffffff',
            borderBottom: isDarkMode ? '1px solid #262626' : '1px solid #f0f0f0',
            alignItems: 'center',
            justifyContent: 'space-between',
            zIndex: 10,
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Button
              type="text"
              icon={<MenuOutlined style={{ fontSize: 18 }} />}
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              style={{ width: 36, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            />
            <div
              style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
              onClick={() => navigateTo('transactions')}
            >
              <div
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 6,
                  background: '#1677ff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#fff',
                  fontWeight: 700,
                  fontSize: 14,
                }}
              >
                J
              </div>
              <Title level={4} style={{ margin: 0, fontSize: 16 }}>
                Jajan
              </Title>
            </div>
          </div>
        </Header>

        {currentRoute === 'transactions' ? (
          <MonthlyTransactions
            boards={boards}
            selectedBoardId={activeBoardId}
            setSelectedBoardId={setSelectedBoardId}
            selectedMob={selectedMob}
            setSelectedMob={setSelectedMob}
            replaceSelectedMob={replaceSelectedMob}
            onBoardsChange={loadBoards}
            reviewRequest={reviewRequest}
            onReviewRequestHandled={clearReviewRequest}
            onAttentionChanged={refreshAttention}
          />
        ) : currentRoute === 'attention' ? (
          <Content style={{ padding: isMobile ? 12 : 24, overflowY: 'auto', flex: 1 }}>
            <Attention onOpenMonth={openMonth} onChanged={refreshAttention} />
          </Content>
        ) : currentRoute === 'dashboard' ? (
          <Content style={{ padding: isMobile ? 12 : 24, overflowY: 'auto', flex: 1 }}>
            <Dashboard
              boards={boards}
              selectedBoardId={activeBoardId}
              selectedMob={selectedMob}
              isDarkMode={isDarkMode}
            />
          </Content>
        ) : currentRoute === 'settings' ? (
          <Content style={{ padding: isMobile ? 12 : 24, overflowY: 'auto', flex: 1 }}>
            <Settings />
          </Content>
        ) : (
          <Content
            style={{
              padding: isMobile ? 12 : 24,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flex: 1,
            }}
          >
            <Result
              status="404"
              title="404"
              subTitle="This page doesn't exist."
              extra={
                <Button type="primary" onClick={() => navigateTo('transactions')}>
                  Back to Monthly Transactions
                </Button>
              }
            />
          </Content>
        )}
      </Layout>
    </Layout>
  );
}

// Keep floating popups (tooltip, popover, popconfirm) inside the viewport on small screens.
const floatingMaxWidth = { maxWidth: 'calc(100vw - 32px)' };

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
      tooltip={{ styles: { root: floatingMaxWidth } }}
      popover={{ styles: { root: floatingMaxWidth } }}
      popconfirm={{ styles: { root: floatingMaxWidth } }}
    >
      <AntdApp
        notification={{
          placement: 'topRight',
          top: 72,
          maxCount: 3,
        }}
        message={{ top: 72, maxCount: 3 }}
      >
        <SettingsProvider>
          <AmountModeProvider>
            <MainLayout isDarkMode={isDarkMode} setIsDarkMode={setIsDarkMode} />
          </AmountModeProvider>
        </SettingsProvider>
      </AntdApp>
    </ConfigProvider>
  );
}

export default App;
