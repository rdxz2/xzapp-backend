import { Typography } from 'antd';
import type { ProjectBrief } from '../types';

/** Emoji (or a color dot) followed by the project name. */
export function ProjectBadge({ project, strong = false }: { project: ProjectBrief; strong?: boolean }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
      {project.emoji ? (
        <span>{project.emoji}</span>
      ) : (
        <span style={{ width: 8, height: 8, borderRadius: '50%', background: project.color, flexShrink: 0 }} />
      )}
      <Typography.Text strong={strong} ellipsis style={{ color: 'inherit' }}>
        {project.name}
      </Typography.Text>
    </span>
  );
}
