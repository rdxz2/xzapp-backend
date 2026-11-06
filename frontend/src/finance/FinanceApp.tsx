import { useCallback, useEffect, useRef, useState } from 'react';
import { Grid, Layout } from 'antd';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import type { Board } from './types';
import { getBoards } from './api';
import { MonthlyTransactions } from './pages/MonthlyTransactions';
import { Attention } from './pages/Attention';
import { Dashboard } from './pages/Dashboard';
import { useFeedback } from './hooks/useFeedback';
import {
  defaultMob,
  getLastBoardId,
  parseTransactionsPath,
  transactionsPath,
} from './utils/transactionsLocation';
import { NotFound } from '../shell/NotFound';

const { Content } = Layout;

const isOnTransactions = (path: string) => /^\/finance\/transactions(\/|$)/.test(path);

interface FinanceAppProps {
  isDarkMode: boolean;
  /** Something that changes the needs-attention inbox was done (refreshes the sidebar badge) */
  onAttentionChanged: () => void;
}

/** Finance routes under `/finance`: Monthly Transactions, Needs attention and Dashboard. */
export function FinanceApp({ isDarkMode, onAttentionChanged }: FinanceAppProps) {
  const message = useFeedback();
  const screens = Grid.useBreakpoint();
  const isMobile = screens.md === false;
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = location.pathname;

  const [boards, setBoards] = useState<Board[]>([]);
  // Initial board/month come from the URL (`/finance/transactions/<boardId>/<mob>`), else the last viewed ones
  // on this device
  const [selectedBoardId, setSelectedBoardId] = useState<number | null>(
    () => parseTransactionsPath(pathname)?.boardId ?? getLastBoardId()
  );
  const [selectedMob, setSelectedMob] = useState<string>(() => {
    const fromUrl = parseTransactionsPath(pathname);
    return fromUrl?.mob ?? defaultMob(fromUrl?.boardId ?? getLastBoardId());
  });
  // Only pass a board that exists (the URL or storage may name a deleted one); falls back to the first board
  const activeBoardId = boards.some((b) => b.id === selectedBoardId) ? selectedBoardId : (boards[0]?.id ?? null);
  // Set when the next URL sync should replace the history entry instead of pushing one
  const replaceUrlRef = useRef(false);

  // Month opened from the needs-attention page; its review opens once it is on screen
  const [reviewRequest, setReviewRequest] = useState<{ boardId: number; mob: string } | null>(null);
  const clearReviewRequest = useCallback(() => setReviewRequest(null), []);

  // Follow the URL (back/forward, links) into the board/month selection; adjusted during render, not in an effect
  const [syncedPath, setSyncedPath] = useState(pathname);
  if (pathname !== syncedPath) {
    setSyncedPath(pathname);
    const fromUrl = parseTransactionsPath(pathname);
    if (fromUrl?.boardId) setSelectedBoardId(fromUrl.boardId);
    if (fromUrl?.mob) setSelectedMob(fromUrl.mob);
    if (!isOnTransactions(pathname)) setReviewRequest(null);
  }

  // Keep the URL on the selected board and month. Incomplete or invalid URLs (`/finance/transactions`, unknown
  // board, malformed month) and redirects replace the history entry; user navigation pushes one.
  useEffect(() => {
    if (!isOnTransactions(pathname) || !activeBoardId) return;
    const target = transactionsPath(activeBoardId, selectedMob);
    const replace = replaceUrlRef.current;
    replaceUrlRef.current = false;
    if (pathname === target) return;
    const fromUrl = parseTransactionsPath(pathname);
    const urlWasValid =
      !!fromUrl?.mob &&
      boards.some((b) => b.id === fromUrl.boardId) &&
      pathname === transactionsPath(fromUrl.boardId as number, fromUrl.mob);
    navigate(target, { replace: replace || !urlWasValid });
  }, [pathname, activeBoardId, selectedMob, boards, navigate]);

  const replaceSelectedMob = useCallback((mob: string) => {
    replaceUrlRef.current = true;
    setSelectedMob(mob);
  }, []);

  const openMonth = (boardId: number, mob: string, review = false) => {
    setSelectedBoardId(boardId);
    setSelectedMob(mob);
    setReviewRequest(review ? { boardId, mob } : null);
    navigate(transactionsPath(boardId, mob));
  };

  // Load Boards
  const applyBoards = useCallback((data: Board[]) => {
    setBoards(data);
    if (data.length > 0) {
      setSelectedBoardId((prev) => {
        if (!prev || !data.some((b) => b.id === prev)) {
          return data[0].id;
        }
        return prev;
      });
    }
  }, []);

  const handleLoadBoardsError = useCallback((err: unknown) => {
    console.error(err);
    message.error('Failed to load boards');
  }, [message]);

  const loadBoards = useCallback(async () => {
    try {
      applyBoards(await getBoards());
    } catch (err: unknown) {
      handleLoadBoardsError(err);
    }
  }, [applyBoards, handleLoadBoardsError]);

  // Initial load (fetched inline so setState only runs in the async callback)
  useEffect(() => {
    getBoards().then(applyBoards).catch(handleLoadBoardsError);
  }, [applyBoards, handleLoadBoardsError]);

  const pagePadding = { padding: isMobile ? 12 : 24, overflowY: 'auto', flex: 1 } as const;

  return (
    <Routes>
      <Route index element={<Navigate to="transactions" replace />} />
      <Route
        path="transactions/*"
        element={
          <MonthlyTransactions
            boards={boards}
            selectedBoardId={activeBoardId}
            setSelectedBoardId={setSelectedBoardId}
            selectedMob={selectedMob}
            setSelectedMob={setSelectedMob}
            replaceSelectedMob={replaceSelectedMob}
            onBoardsChange={loadBoards}
            reviewRequest={reviewRequest}
            onReviewRequestHandled={clearReviewRequest}
            onAttentionChanged={onAttentionChanged}
          />
        }
      />
      <Route
        path="attention"
        element={
          <Content style={pagePadding}>
            <Attention onOpenMonth={openMonth} onChanged={onAttentionChanged} />
          </Content>
        }
      />
      <Route
        path="dashboard"
        element={
          <Content style={pagePadding}>
            <Dashboard
              boards={boards}
              selectedBoardId={activeBoardId}
              selectedMob={selectedMob}
              isDarkMode={isDarkMode}
            />
          </Content>
        }
      />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
