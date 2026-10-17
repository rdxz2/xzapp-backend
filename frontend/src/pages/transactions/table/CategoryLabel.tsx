import React from 'react';
import { theme } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import type { Category } from '../../../types';

interface CategoryLabelProps {
  category: Pick<Category, 'name' | 'color' | 'is_income'>;
}

/** Category name after a dot in its color; the board's income category also gets a success-colored lock icon. */
export const CategoryLabel: React.FC<CategoryLabelProps> = ({ category }) => {
  const { token } = theme.useToken();
  return (
    <span title={category.is_income ? "Income category (can't be deleted)" : undefined}>
      <span
        aria-hidden
        style={{
          display: 'inline-block',
          width: 8,
          height: 8,
          borderRadius: '50%',
          background: category.color,
          marginInlineEnd: 6,
          verticalAlign: 'middle',
          position: 'relative',
          top: -1,
        }}
      />
      {category.is_income && <LockOutlined style={{ color: token.colorSuccess, marginInlineEnd: 4 }} />}
      {category.name}
    </span>
  );
};
