import React from 'react';
import { theme } from 'antd';
import { LockOutlined } from '@ant-design/icons';

interface CategoryLabelProps {
  name: string;
  isIncome: boolean;
}

/** Category name; the board's income category gets a success-colored lock icon. */
export const CategoryLabel: React.FC<CategoryLabelProps> = ({ name, isIncome }) => {
  const { token } = theme.useToken();
  if (!isIncome) return <>{name}</>;
  return (
    <span title="Income category (can't be deleted)">
      <LockOutlined style={{ color: token.colorSuccess, marginInlineEnd: 4 }} />
      {name}
    </span>
  );
};
