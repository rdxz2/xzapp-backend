import React from 'react';
import { Button, Modal, Space, Typography } from 'antd';

const { Text } = Typography;

interface MissingMobModalProps {
  mob: string | null;
  creating: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Asks before initializing a MOB that is not the current month (the previous month's plan is copied in). */
export const MissingMobModal: React.FC<MissingMobModalProps> = ({ mob, creating, onCancel, onConfirm }) => (
  <Modal
    title={`Month ${mob} Not Found`}
    open={!!mob}
    onCancel={() => {
      if (!creating) onCancel();
    }}
    mask={{ closable: !creating }}
    closable={!creating}
    footer={[
      <Button key="cancel" disabled={creating} onClick={onCancel}>
        No, Cancel
      </Button>,
      <Button key="create" type="primary" loading={creating} onClick={onConfirm}>
        Yes, Create Month
      </Button>,
    ]}
  >
    <Space direction="vertical" size={12}>
      <Text>
        The Month-of-Book <Text strong>{mob}</Text> does not exist in this board yet.
      </Text>
      <Text type="secondary" style={{ fontSize: 13 }}>
        Would you like to initialize this month now? Income and allocation rows from the previous month will be copied in as planned (unpaid) rows.
      </Text>
    </Space>
  </Modal>
);
