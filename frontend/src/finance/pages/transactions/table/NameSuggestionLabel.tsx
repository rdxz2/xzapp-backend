import React from 'react';
import { Typography } from 'antd';
import type { Category, NameSuggestion } from '../../../types';
import { HumanAmount } from '../../../components/HumanAmount';
import { CategoryLabel } from './CategoryLabel';

const { Text } = Typography;

/** Autocomplete entry of a known name: the name, then its latest row's category and amount */
export const NameSuggestionLabel: React.FC<{ suggestion: NameSuggestion; categories: Category[] }> = ({
  suggestion,
  categories,
}) => {
  const category = categories.find((c) => c.id === suggestion.category);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <Text ellipsis style={{ flex: 1, minWidth: 0 }}>
        {suggestion.name}
      </Text>
      {category && (
        <Text type="secondary" style={{ fontSize: 12, flexShrink: 0 }}>
          <CategoryLabel category={category} />
        </Text>
      )}
      <HumanAmount
        value={suggestion.amount}
        tabIndex={-1}
        copyable={false}
        underline={false}
        style={{ fontSize: 12, flexShrink: 0 }}
      />
    </div>
  );
};
