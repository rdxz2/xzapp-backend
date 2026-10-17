import React from 'react';
import type { BoardMobData, Category } from '../../../types';
import type { FeedbackApi } from '../../../hooks/useFeedback';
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

/** Table view of a month: spreadsheet grid on desktop, compact list with an edit drawer on mobile. */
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
  return isMobile ? (
    <MobileTransactionList
      boardMobData={boardMobData}
      mutations={mutations}
      onAddCategory={onAddCategory}
      onEditCategory={onEditCategory}
    />
  ) : (
    <TransactionTable
      boardMobData={boardMobData}
      mutations={mutations}
      onAddCategory={onAddCategory}
      onEditCategory={onEditCategory}
    />
  );
};
