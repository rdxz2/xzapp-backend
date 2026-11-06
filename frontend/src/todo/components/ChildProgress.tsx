import { Flex, Progress, Typography } from 'antd';

interface Props {
  done: number;
  total: number;
  width?: number;
}

/** Progress of a task's direct children ("3/5"). */
export function ChildProgress({ done, total, width = 80 }: Props) {
  if (total === 0) return null;
  const percent = Math.round((done / total) * 100);
  return (
    <Flex align="center" gap={6}>
      <Progress
        percent={percent}
        showInfo={false}
        size="small"
        status={done === total ? 'success' : 'normal'}
        style={{ width, margin: 0 }}
      />
      <Typography.Text type="secondary" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
        {done}/{total}
      </Typography.Text>
    </Flex>
  );
}
