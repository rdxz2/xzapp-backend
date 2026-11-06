import { useState } from 'react';
import { Breadcrumb, Card, Empty, Flex, Result, Skeleton, Switch, Typography } from 'antd';
import { Link, useParams } from 'react-router';
import { getTag, getTasks } from '../api';
import { useLoader } from '../hooks/useLoader';
import { useTaskActions } from '../hooks/useTaskActions';
import { TaskRow } from '../components/TaskRow';

/** Every task with a tag, across all active projects. */
export function TagTasksPage() {
  const { tagId } = useParams();
  const [showCompleted, setShowCompleted] = useState(false);
  const { data, error, reload } = useLoader(
    () =>
      Promise.all([getTag(Number(tagId)), getTasks({ tag: Number(tagId), completed: showCompleted ? 'all' : 'false' })]),
    [tagId, showCompleted],
  );
  const [tag, tasks] = data ?? [null, null];
  const { handlers, modals } = useTaskActions({ onChanged: reload });

  if (error) return <Result status="404" title="Tag not found" extra={<Link to="/todo/tags">All tags</Link>} />;

  return (
    <Flex vertical gap={12}>
      <Breadcrumb items={[{ title: <Link to="/todo/tags">Tags</Link> }, { title: tag ? `@${tag.name}` : '…' }]} />
      <Flex align="center" justify="space-between" wrap gap={8}>
        <Typography.Title level={2} style={{ margin: 0, color: tag?.color }}>
          @{tag?.name}
        </Typography.Title>
        <Flex align="center" gap={8}>
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            Show completed
          </Typography.Text>
          <Switch size="small" checked={showCompleted} onChange={setShowCompleted} />
        </Flex>
      </Flex>
      {tasks === null ? (
        <Card>
          <Skeleton active />
        </Card>
      ) : tasks.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No tasks with this tag" />
      ) : (
        <div>
          {tasks.map((t) => (
            <TaskRow key={t.id} task={t} showLocation {...handlers} />
          ))}
        </div>
      )}
      {modals}
    </Flex>
  );
}
