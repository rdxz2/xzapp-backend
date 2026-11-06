import { Tag as AntTag } from 'antd';
import { Link } from 'react-router';
import type { TagBrief } from '../types';

/** A task tag; clicking it opens the tag view. */
export function TagChip({ tag }: { tag: TagBrief }) {
  return (
    <Link to={`/todo/tags/${tag.id}`} onClick={(e) => e.stopPropagation()}>
      <AntTag color={tag.color} variant="outlined" style={{ marginInlineEnd: 0, cursor: 'pointer' }}>
        @{tag.name}
      </AntTag>
    </Link>
  );
}
