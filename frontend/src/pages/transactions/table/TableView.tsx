import React from 'react';
import type { BoardMobData, Category } from '../../../types';
import type { FeedbackApi } from '../../../hooks/useFeedback';
import { CategoryOverview } from './CategoryOverview';
import { MobileTransactionList } from './MobileTransactionList';
import { TransactionTable } from './TransactionTable';
import { useTransactionMutations } from './useTransactionMutations';

interface TableViewProps {
  boardMobData: BoardMobData;
  setBoardMobData: React.Dispatch<React.SetStateAction<BoardMobData | null>>;
  reload: () => Promise<void>;
  message: FeedbackApi;
  isMobile: boolean;
  onAddCategory: () => void;
  onEditCategory: (category: Category) => void;
}

/**
 * Table of a month with the category overview: overview panel left of the spreadsheet grid on desktop; on mobile a
 * collapsed overview above a compact list with an edit drawer.
 */
export const TableView: React.FC<TableViewProps> = ({
  boardMobData,
  setBoardMobData,
  reload,
  message,
  isMobile,
  onAddCategory,
  onEditCategory,
}) => {
  const mutations = useTransactionMutations(boardMobData, setBoardMobData, reload, message);
  const overview = (
    <CategoryOverview
      categories={boardMobData.categories}
      boardAllocated={Number(boardMobData.stats.allocated ?? 0)}
      isMobile={isMobile}
      onAddCategory={onAddCategory}
      onEditCategory={onEditCategory}
    />
  );
  if (isMobile) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {overview}
        <MobileTransactionList
          boardMobData={boardMobData}
          mutations={mutations}
          onAddCategory={onAddCategory}
          onEditCategory={onEditCategory}
        />
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
      {overview}
      <div style={{ flex: 1, minWidth: 0 }}>
        <TransactionTable boardMobData={boardMobData} mutations={mutations} onEditCategory={onEditCategory} />
      </div>
    </div>
  );
};
