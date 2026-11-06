import { useState } from 'react';
import { Avatar, Badge, Button, Menu, Tooltip, Typography, theme as antdTheme, type ButtonProps, type MenuProps } from 'antd';
import {
  AlertOutlined,
  AppstoreOutlined,
  BarChartOutlined,
  BulbFilled,
  CalendarOutlined,
  CarryOutOutlined,
  CheckSquareOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  MoonOutlined,
  ScheduleOutlined,
  SettingOutlined,
  TagsOutlined,
  UserOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router';
import { useProjects } from '../todo/hooks/projectsContext';

const { Title, Text } = Typography;

/** Submenu keys; every other menu key is the path it opens */
const FINANCE = 'finance';
const TODO = 'todo';
const TODO_PROJECTS = 'todo-projects';

// Per-device memory of the open sections; storage can be unavailable, so access is guarded
const OPEN_KEYS_KEY = 'app.menuOpenKeys';
const readOpenKeys = (): string[] => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(OPEN_KEYS_KEY) ?? 'null');
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : [FINANCE, TODO];
  } catch {
    return [FINANCE, TODO];
  }
};
const writeOpenKeys = (keys: string[]) => {
  try {
    localStorage.setItem(OPEN_KEYS_KEY, JSON.stringify(keys));
  } catch (err) {
    console.error(err);
  }
};

/** Menu item of the current path (a task page selects nothing: its project is shown in the breadcrumb). */
function selectedKey(pathname: string): string {
  if (pathname.startsWith('/finance/transactions')) return '/finance/transactions';
  if (pathname.startsWith('/todo/tags')) return '/todo/tags';
  return pathname.replace(/\/$/, '');
}

/** Submenus that hold the current path, opened when the path changes. */
function sectionKeys(pathname: string): string[] {
  if (pathname.startsWith('/finance')) return [FINANCE];
  if (pathname.startsWith('/todo/projects')) return [TODO, TODO_PROJECTS];
  if (pathname.startsWith('/todo')) return [TODO];
  return [];
}

/** Count badge in a menu item's right-aligned `extra` slot (a flex label would wrap below the icon in fly-outs) */
const countBadge = (count: number, color?: string) =>
  count > 0 ? <Badge count={count} size="small" overflowCount={99} color={color} /> : undefined;

interface SidebarProps {
  isDarkMode: boolean;
  onToggleTheme: () => void;
  /** Actionable items of the finance needs-attention inbox */
  attentionCount: number;
  /** Open todo tasks due today or overdue */
  todayCount: number;
  onCloseDrawer?: () => void;
  /** Desktop sidebar collapsed to icons; the toggle is shown only when `onToggleCollapsed` is given */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

export function Sidebar({
  isDarkMode,
  onToggleTheme,
  attentionCount,
  todayCount,
  onCloseDrawer,
  collapsed = false,
  onToggleCollapsed,
}: SidebarProps) {
  const { token } = antdTheme.useToken();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { projects } = useProjects();

  const go = (path: string) => {
    navigate(path);
    onCloseDrawer?.();
  };

  // Open sections; the section of a newly visited page opens (adjusted during render, not in an effect)
  const [openKeys, setOpenKeys] = useState<string[]>(() => [...new Set([...readOpenKeys(), ...sectionKeys(pathname)])]);
  const [openedFor, setOpenedFor] = useState(pathname);
  if (pathname !== openedFor) {
    setOpenedFor(pathname);
    const missing = sectionKeys(pathname).filter((k) => !openKeys.includes(k));
    if (missing.length > 0) setOpenKeys([...openKeys, ...missing]);
  }
  const changeOpenKeys = (keys: string[]) => {
    setOpenKeys(keys);
    writeOpenKeys(keys);
  };

  // A closed (or icon-only) section shows a dot when something inside it needs a look
  const sectionIcon = (key: string, icon: React.ReactNode, flagged: boolean) => (
    <Badge dot={flagged && (collapsed || !openKeys.includes(key))} size="small">
      {icon}
    </Badge>
  );

  const items: MenuProps['items'] = [
    {
      key: FINANCE,
      icon: sectionIcon(FINANCE, <WalletOutlined />, attentionCount > 0),
      label: 'Finance',
      children: [
        { key: '/finance/transactions', icon: <CalendarOutlined />, label: 'Monthly Transactions' },
        { key: '/finance/attention', icon: <AlertOutlined />, label: 'Needs attention', extra: countBadge(attentionCount) },
        { key: '/finance/dashboard', icon: <BarChartOutlined />, label: 'Dashboard' },
      ],
    },
    {
      key: TODO,
      icon: sectionIcon(TODO, <CheckSquareOutlined />, todayCount > 0),
      label: 'Todo',
      children: [
        { key: '/todo/today', icon: <CarryOutOutlined />, label: 'Today', extra: countBadge(todayCount, token.colorPrimary) },
        { key: '/todo/upcoming', icon: <ScheduleOutlined />, label: 'Upcoming' },
        {
          key: TODO_PROJECTS,
          icon: <AppstoreOutlined />,
          label: 'Projects',
          children: [
            { key: '/todo/projects', label: 'All projects' },
            ...projects.map((p) => ({
              key: `/todo/projects/${p.id}`,
              icon: p.emoji ? (
                <span>{p.emoji}</span>
              ) : (
                <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: p.color }} />
              ),
              label: p.name,
              extra: p.pending_count > 0 ? p.pending_count : undefined,
            })),
          ],
        },
        { key: '/todo/tags', icon: <TagsOutlined />, label: 'Tags' },
      ],
    },
  ];

  const sidebarActions: (ButtonProps & { key: string; title: string })[] = [
    {
      key: 'theme',
      title: isDarkMode ? 'Light mode' : 'Dark mode',
      icon: isDarkMode ? <BulbFilled /> : <MoonOutlined />,
      'aria-label': isDarkMode ? 'Switch to light mode' : 'Switch to dark mode',
      onClick: onToggleTheme,
    },
    {
      key: 'settings',
      title: 'Settings',
      icon: <SettingOutlined />,
      'aria-label': 'Settings',
      color: pathname === '/settings' ? 'primary' : 'default',
      onClick: () => go('/settings'),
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
        background: token.colorBgContainer,
      }}
    >
      {/* Brand Header */}
      <div
        style={{
          padding: collapsed ? '16px 0' : '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'flex-start',
          borderBottom: `1px solid ${token.colorBorderSecondary}`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }} onClick={() => go('/')}>
          <BrandMark size={32} />
          {!collapsed && (
            <div>
              <Title level={4} style={{ margin: 0, fontSize: 16, lineHeight: 1.2 }}>
                xzapp
              </Title>
              <Text type="secondary" style={{ fontSize: 11 }}>
                Finance & Todo
              </Text>
            </div>
          )}
        </div>
      </div>

      {/* Navigation Menu: one collapsible section per app */}
      <div style={{ flex: 1, padding: collapsed ? '12px 0' : '12px 8px', overflowY: 'auto', overflowX: 'hidden' }}>
        <Menu
          mode="inline"
          inlineCollapsed={collapsed}
          selectedKeys={[selectedKey(pathname)]}
          // Icon-only, the sections open as fly-outs managed by the menu itself
          {...(collapsed ? {} : { openKeys, onOpenChange: changeOpenKeys })}
          onClick={({ key }) => go(key)}
          style={{ borderRight: 0, background: 'transparent' }}
          items={items}
        />
      </div>

      {/* Sidebar profile section at bottom */}
      <div
        style={{
          padding: collapsed ? '14px 8px' : '14px 16px',
          borderTop: `1px solid ${token.colorBorderSecondary}`,
          background: token.colorFillQuaternary,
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
          <Avatar size="default" icon={<UserOutlined />} style={{ backgroundColor: token.colorPrimary, flexShrink: 0 }} />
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

/** Square "X" logo of the sidebar and the mobile header */
export function BrandMark({ size }: { size: number }) {
  const { token } = antdTheme.useToken();
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size / 4,
        background: token.colorPrimary,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: token.colorTextLightSolid,
        fontWeight: 700,
        fontSize: size / 2,
        flexShrink: 0,
      }}
    >
      X
    </div>
  );
}
