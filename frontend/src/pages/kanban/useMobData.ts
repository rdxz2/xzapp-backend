import { useCallback, useEffect, useState } from 'react';
import { getBoardMobData } from '../../api';
import type { BoardMobData } from '../../types';
import type { FeedbackApi } from '../../hooks/useFeedback';

export interface MissingMobPrompt {
  mob: string;
  boardId: number;
  period: { start_date: string; end_date: string };
}

/**
 * Loads the selected board's MOB payload and tracks the "missing MOB" prompt.
 * `loading` is derived: true until the current board/MOB pair has been fetched once.
 */
export function useMobData(selectedBoardId: number | null, selectedMob: string, message: FeedbackApi) {
  const [data, setData] = useState<BoardMobData | null>(null);
  const [missingMobPrompt, setMissingMobPrompt] = useState<MissingMobPrompt | null>(null);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [creatingMissingMob, setCreatingMissingMob] = useState(false);

  const requestKey = selectedBoardId ? `${selectedBoardId}:${selectedMob}` : null;
  const loading = requestKey !== null && fetchedKey !== requestKey;

  const applyResponse = useCallback(
    (res: BoardMobData, boardId: number) => {
      if (res.exists === false) {
        setData(null);
        setMissingMobPrompt({ mob: res.mob, boardId, period: res.period });
        return;
      }
      setMissingMobPrompt(null);
      setData(res);
      if (res.is_new_mob) {
        message.info(`Month ${res.mob} initialized!`);
      }
    },
    [message]
  );

  const handleLoadError = useCallback(
    (err: unknown) => {
      console.error(err);
      message.error('Failed to load board month data');
    },
    [message]
  );

  // Fetch on board/MOB change; the ignore flag drops responses for a stale selection
  useEffect(() => {
    if (!selectedBoardId || !requestKey) return;
    let ignore = false;
    getBoardMobData(selectedBoardId, selectedMob)
      .then((res) => {
        if (!ignore) applyResponse(res, selectedBoardId);
      })
      .catch((err: unknown) => {
        if (!ignore) handleLoadError(err);
      })
      .finally(() => {
        if (!ignore) setFetchedKey(requestKey);
      });
    return () => {
      ignore = true;
    };
  }, [selectedBoardId, selectedMob, requestKey, applyResponse, handleLoadError]);

  // Re-fetch after a mutation (or force-create the MOB)
  const reload = useCallback(
    async (forceAutoCreate?: boolean) => {
      if (!selectedBoardId) return;
      try {
        applyResponse(await getBoardMobData(selectedBoardId, selectedMob, forceAutoCreate), selectedBoardId);
      } catch (err: unknown) {
        handleLoadError(err);
      }
    },
    [selectedBoardId, selectedMob, applyResponse, handleLoadError]
  );

  const confirmCreateMissingMob = async () => {
    if (!missingMobPrompt) return;
    try {
      setCreatingMissingMob(true);
      await reload(true);
      setMissingMobPrompt(null);
    } finally {
      setCreatingMissingMob(false);
    }
  };

  return {
    // No board selected means no data, regardless of what was last fetched
    boardMobData: selectedBoardId ? data : null,
    setBoardMobData: setData,
    loading,
    reload,
    missingMobPrompt,
    dismissMissingMobPrompt: () => setMissingMobPrompt(null),
    creatingMissingMob,
    confirmCreateMissingMob,
  };
}
