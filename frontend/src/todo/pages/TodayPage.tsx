import { Card, Empty, Flex, Skeleton, Typography } from 'antd';
import dayjs from 'dayjs';
import { getTasks } from '../api';
import { useLoader } from '../hooks/useLoader';
import { useTaskActions } from '../hooks/useTaskActions';
import { TaskRow } from '../components/TaskRow';
import { Section } from '../components/Section';

/** Open tasks across all active projects that are overdue or due today. */
export function TodayPage() {
  const { data: tasks, reload } = useLoader(
    () => getTasks({ completed: 'false', deadline_before: dayjs().add(1, 'day').startOf('day').toISOString() }),
    [],
  );
  const { handlers, modals } = useTaskActions({ onChanged: reload });

  const startOfToday = dayjs().startOf('day');
  const overdue = (tasks ?? []).filter((t) => dayjs(t.deadline).isBefore(startOfToday));
  const today = (tasks ?? []).filter((t) => !dayjs(t.deadline).isBefore(startOfToday));

  return (
    <Flex vertical gap={8}>
      <Flex align="baseline" gap={12}>
        <Typography.Title level={2} style={{ margin: 0 }}>
          Today
        </Typography.Title>
        <Typography.Text type="secondary">{dayjs().format('ddd, D MMM')}</Typography.Text>
      </Flex>
      {tasks === null ? (
        <Card>
          <Skeleton active />
        </Card>
      ) : tasks.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Nothing due today. Enjoy! 🎉" />
      ) : (
        <>
          {overdue.length > 0 && (
            <Section title="Overdue" count={overdue.length} danger>
              {overdue.map((t) => (
                <TaskRow key={t.id} task={t} showLocation {...handlers} />
              ))}
            </Section>
          )}
          <Section title="Today" count={today.length}>
            {today.length === 0 ? (
              <Typography.Text type="secondary" style={{ padding: '8px 0' }}>
                Nothing else due today.
              </Typography.Text>
            ) : (
              today.map((t) => <TaskRow key={t.id} task={t} showLocation {...handlers} />)
            )}
          </Section>
        </>
      )}
      {modals}
    </Flex>
  );
}
