import { Grid, Layout } from 'antd';
import { Navigate, Route, Routes } from 'react-router';
import { ProjectsPage } from './pages/ProjectsPage';
import { TaskListPage } from './pages/TaskListPage';
import { TodayPage } from './pages/TodayPage';
import { UpcomingPage } from './pages/UpcomingPage';
import { TagsPage } from './pages/TagsPage';
import { TagTasksPage } from './pages/TagTasksPage';
import { GoToTaskBar } from './components/GoToTaskBar';
import { TaskSearchBar } from './components/TaskSearchBar';

const { Content } = Layout;

/** Todo routes under `/todo`: Today, Upcoming, Projects (and their tasks) and Tags. */
export function TodoApp() {
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;

  return (
    <Content style={{ padding: isMobile ? 16 : '24px 32px', overflowY: 'auto', flex: 1 }}>
      <div style={{ maxWidth: 960, margin: '0 auto' }}>
        <Routes>
          <Route index element={<Navigate to="today" replace />} />
          <Route path="today" element={<TodayPage />} />
          <Route path="upcoming" element={<UpcomingPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="projects/:projectId" element={<TaskListPage />} />
          <Route path="tasks/:taskId" element={<TaskListPage />} />
          <Route path="tags" element={<TagsPage />} />
          <Route path="tags/:tagId" element={<TagTasksPage />} />
          <Route path="*" element={<Navigate to="/todo/today" replace />} />
        </Routes>
        <GoToTaskBar />
        <TaskSearchBar />
      </div>
    </Content>
  );
}
