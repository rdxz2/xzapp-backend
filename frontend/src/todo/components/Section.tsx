import type { ReactNode } from 'react';
import { Flex, Typography } from 'antd';

/** A titled group of task rows with a count (Today / Upcoming). */
export function Section({ title, count, danger, children }: { title: string; count: number; danger?: boolean; children: ReactNode }) {
  return (
    <Flex vertical>
      <Typography.Title level={5} type={danger ? 'danger' : undefined} style={{ margin: '8px 0' }}>
        {title}{' '}
        <Typography.Text type="secondary" style={{ fontWeight: 400 }}>
          {count}
        </Typography.Text>
      </Typography.Title>
      {children}
    </Flex>
  );
}
