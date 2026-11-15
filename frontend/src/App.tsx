import { useCallback, useEffect, useState } from 'react';
import {
  App as AntdApp,
  Button,
  ConfigProvider,
  Drawer,
  Grid,
  Layout,
  Typography,
  message as antdStaticMessage,
  theme as antdTheme,
} from 'antd';
import { MenuOutlined } from '@ant-design/icons';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import dayjs from 'dayjs';
import { getAttention } from './finance/api';
import { FinanceApp } from './finance/FinanceApp';
import { Settings } from './finance/pages/Settings';
import { SettingsProvider } from './finance/components/SettingsProvider';
import { AmountModeProvider } from './finance/components/AmountModeProvider';
import { getTasks } from './todo/api';
import { TodoApp } from './todo/TodoApp';
import { ProjectsProvider } from './todo/components/ProjectsProvider';
import { LiveProvider } from './todo/components/LiveProvider';
import { useProjects } from './todo/hooks/projectsContext';
import { BrandMark, Sidebar } from './shell/Sidebar';
import { NotFound } from './shell/NotFound';

antdStaticMessage.config({
  top: 72,
  maxCount: 3,
});

const { Sider, Content, Header } = Layout;
const { Title } = Typography;

const SIDER_WIDTH = 248;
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

/**
 * Sidebar badges: finance needs-attention count (re-fetched on every page change, on window focus and after
 * `refreshAttention()`) and the todo Today count (open tasks due before tomorrow; on page and project changes).
 */
function useSidebarCounts(pathname: string) {
  const { projects } = useProjects();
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
  }, [pathname, attentionRefresh]);
  useEffect(() => {
    window.addEventListener('focus', refreshAttention);
    return () => window.removeEventListener('focus', refreshAttention);
  }, [refreshAttention]);

  const [todayCount, setTodayCount] = useState(0);
  useEffect(() => {
    let ignore = false;
    getTasks({ completed: 'false', deadline_before: dayjs().add(1, 'day').startOf('day').toISOString() })
      .then((tasks) => {
        if (!ignore) setTodayCount(tasks.length);
      })
      .catch((err: unknown) => console.error(err));
    return () => {
      ignore = true;
    };
  }, [pathname, projects]);

  return { attentionCount, refreshAttention, todayCount };
}

function MainLayout({ isDarkMode, onToggleTheme }: { isDarkMode: boolean; onToggleTheme: () => void }) {
  const { token } = antdTheme.useToken();
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [siderCollapsed, setSiderCollapsed] = useState(readSiderCollapsed);
  const toggleSiderCollapsed = () => {
    writeSiderCollapsed(!siderCollapsed);
    setSiderCollapsed(!siderCollapsed);
  };
  const { attentionCount, refreshAttention, todayCount } = useSidebarCounts(pathname);
  const sidebarProps = { isDarkMode, onToggleTheme, attentionCount, todayCount };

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
          background: token.colorBgContainer,
          borderRight: `1px solid ${token.colorBorderSecondary}`,
          height: '100vh',
          maxHeight: '100vh',
        }}
        className="app-sider app-desktop-sider"
      >
        <Sidebar {...sidebarProps} collapsed={siderCollapsed} onToggleCollapsed={toggleSiderCollapsed} />
      </Sider>

      {/* Mobile Off-Canvas Drawer */}
      <Drawer
        open={mobileDrawerOpen}
        onClose={() => setMobileDrawerOpen(false)}
        placement="left"
        size={SIDER_WIDTH + 12}
        closable={false}
        styles={{ body: { padding: 0, overflow: 'hidden', background: token.colorBgContainer } }}
      >
        <Sidebar {...sidebarProps} onCloseDrawer={() => setMobileDrawerOpen(false)} />
      </Drawer>

      {/* Main Content Area */}
      <Layout style={{ height: '100dvh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {/* Mobile Top Header (hidden on desktop via CSS) */}
        <Header
          className="app-mobile-header"
          style={{
            height: 52,
            padding: '0 12px 0 8px',
            lineHeight: '52px',
            background: token.colorBgContainer,
            borderBottom: `1px solid ${token.colorBorderSecondary}`,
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
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }} onClick={() => navigate('/')}>
              <BrandMark size={28} />
              <Title level={4} style={{ margin: 0, fontSize: 16 }}>
                xzapp
              </Title>
            </div>
          </div>
        </Header>

        <Routes>
          <Route path="/" element={<Navigate to="/finance/transactions" replace />} />
          <Route
            path="/finance/*"
            element={<FinanceApp isDarkMode={isDarkMode} onAttentionChanged={refreshAttention} />}
          />
          <Route path="/todo/*" element={<TodoApp />} />
          <Route
            path="/settings"
            element={
              <Content style={{ padding: isMobile ? 12 : 24, overflowY: 'auto', flex: 1 }}>
                <Settings />
              </Content>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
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
        algorithm: isDarkMode ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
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
            <LiveProvider>
              <ProjectsProvider>
                <MainLayout isDarkMode={isDarkMode} onToggleTheme={() => setIsDarkMode((dark) => !dark)} />
              </ProjectsProvider>
            </LiveProvider>
          </AmountModeProvider>
        </SettingsProvider>
      </AntdApp>
    </ConfigProvider>
  );
}

export default App;
