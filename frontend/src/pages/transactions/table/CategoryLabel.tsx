import React from 'react';
import { theme } from 'antd';
import { LockOutlined } from '@ant-design/icons';
import type { Category } from '../../../types';
import type { CategoryOption } from './rows';

interface CategoryLabelProps {
  category: Pick<Category, 'name' | 'color' | 'is_income'>;
  /** The color dot; off in the Category Overview */
  showColor?: boolean;
}

/** Category name after a dot in its color; the board's income category also gets a success-colored lock icon. */
export const CategoryLabel: React.FC<CategoryLabelProps> = ({ category, showColor = true }) => {
  const { token } = theme.useToken();
  return (
    <span title={category.is_income ? "Income category (can't be deleted)" : undefined}>
      {showColor && (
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
      )}
      {category.is_income && <LockOutlined style={{ color: token.colorSuccess, marginInlineEnd: 4 }} />}
      {category.name}
    </span>
  );
};

/** Selected value of a category dropdown: the option's category with its color dot */
export const CategoryOptionLabel: React.FC<{ options: CategoryOption[]; value: unknown }> = ({ options, value }) => {
  const option = options.find((o) => o.value === value);
  return option ? <CategoryLabel category={option.category} /> : null;
};
