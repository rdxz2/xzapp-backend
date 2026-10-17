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
    title={`Create ${mob}?`}
    open={!!mob}
    onCancel={() => {
      if (!creating) onCancel();
    }}
    mask={{ closable: !creating }}
    closable={!creating}
    footer={[
      <Button key="cancel" disabled={creating} onClick={onCancel}>
        Cancel
      </Button>,
      <Button key="create" type="primary" loading={creating} onClick={onConfirm}>
        Create Month
      </Button>,
    ]}
  >
    <Space direction="vertical" size={12}>
      <Text>
        <Text strong>{mob}</Text> doesn't exist in this board yet.
      </Text>
      <Text type="secondary" style={{ fontSize: 13 }}>
        Last month's income, allocations and recurring rows will be copied in as unpaid rows.
      </Text>
    </Space>
  </Modal>
);
