import { App, Button, Card, ColorPicker, Empty, Flex, Popconfirm, Skeleton, Typography, theme } from 'antd';
import { DeleteOutlined, RightOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router';
import { deleteTag, errorMessage, getTags, updateTag } from '../api';
import type { Tag } from '../types';
import { useLoader } from '../hooks/useLoader';
import { COLOR_POOL } from '../utils/colors';

/** All tags with task counts: rename, recolor, delete, open the tag view. */
export function TagsPage() {
  const { message } = App.useApp();
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const { data: tags, reload: load, setData: setTags } = useLoader(() => getTags(), []);

  const save = async (tag: Tag, data: Partial<Pick<Tag, 'name' | 'color'>>) => {
    try {
      const saved = await updateTag(tag.id, data);
      setTags((prev) => prev.map((t) => (t.id === tag.id ? saved : t)));
    } catch (err) {
      message.error(errorMessage(err, 'Could not save the tag'));
    }
  };

  const remove = async (tag: Tag) => {
    try {
      await deleteTag(tag.id);
      message.success(`Deleted @${tag.name}`);
      load();
    } catch (err) {
      message.error(errorMessage(err, 'Could not delete the tag'));
    }
  };

  return (
    <Flex vertical gap={16}>
      <Flex vertical gap={4}>
        <Typography.Title level={2} style={{ margin: 0 }}>
          Tags
        </Typography.Title>
        <Typography.Text type="secondary">Type @name in quick add to create a tag. Click a tag to see its tasks.</Typography.Text>
      </Flex>
      {tags === null ? (
        <Card>
          <Skeleton active />
        </Card>
      ) : tags.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No tags yet" />
      ) : (
        <Card styles={{ body: { padding: 0 } }}>
          {tags.map((tag, i) => (
            <Flex
              key={tag.id}
              align="center"
              gap={12}
              onClick={() => navigate(`/todo/tags/${tag.id}`)}
              style={{
                padding: '10px 16px',
                cursor: 'pointer',
                borderTop: i ? `1px solid ${token.colorBorderSecondary}` : 'none',
              }}
            >
              <span onClick={(e) => e.stopPropagation()}>
                <ColorPicker
                  size="small"
                  value={tag.color}
                  disabledAlpha
                  presets={[{ label: 'Colors', colors: COLOR_POOL }]}
                  onChangeComplete={(c) => void save(tag, { color: c.toHexString() })}
                />
              </span>
              <span onClick={(e) => e.stopPropagation()} style={{ flex: 1, minWidth: 0 }}>
                <Typography.Text
                  strong
                  style={{ color: tag.color }}
                  editable={{ onChange: (name) => name !== tag.name && void save(tag, { name }), triggerType: ['icon'] }}
                >
                  {tag.name}
                </Typography.Text>
              </span>
              <Typography.Text type="secondary" style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                {tag.open_task_count} open · {tag.task_count} total
              </Typography.Text>
              <span onClick={(e) => e.stopPropagation()}>
                <Popconfirm
                  title={`Delete @${tag.name}?`}
                  description="It is removed from its tasks; the tasks stay."
                  okText="Delete"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => remove(tag)}
                >
                  <Button type="text" danger size="small" icon={<DeleteOutlined />} aria-label="Delete tag" />
                </Popconfirm>
              </span>
              <RightOutlined style={{ color: token.colorTextQuaternary, fontSize: 11 }} />
            </Flex>
          ))}
        </Card>
      )}
    </Flex>
  );
}
