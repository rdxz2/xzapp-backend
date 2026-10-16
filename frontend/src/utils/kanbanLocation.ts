import dayjs from 'dayjs';

/** Kanban URLs are `/kanban/<boardId>/<YYYY-MM>`; `/` and `/kanban` resolve to the last viewed board and month. */
const KANBAN_PATH = /^\/kanban\/(\d+)(?:\/([^/]+))?\/?$/;
const MOB_FORMAT = /^\d{4}-(0[1-9]|1[0-2])$/;

const LAST_BOARD_KEY = 'kanban.lastBoardId';
const LAST_MOB_KEY = 'kanban.lastMobByBoard';
const LAST_CATEGORY_KEY = 'kanban.lastCategoryByBoard';

export const currentMob = () => dayjs().format('YYYY-MM');

export const kanbanPath = (boardId: number, mob: string) => `/kanban/${boardId}/${mob}`;

export const isKanbanPath = (path: string) => path === '/' || path === '/kanban' || KANBAN_PATH.test(path);

/** Board and month from a `/kanban/<boardId>/<mob>` path; `mob` is null when missing or malformed. */
export const parseKanbanPath = (path: string): { boardId: number; mob: string | null } | null => {
  const match = KANBAN_PATH.exec(path);
  if (!match) return null;
  const mob = match[2] && MOB_FORMAT.test(match[2]) ? match[2] : null;
  return { boardId: Number(match[1]), mob };
};

// Per-device memory of the last viewed board, month (per board) and mobile category (per board).
// Storage can be unavailable (private mode, blocked site data), so every access is guarded.
const readMap = (key: string): Record<string, string | number> => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string | number>) : {};
  } catch {
    return {};
  }
};

const writeMapEntry = (key: string, boardId: number, value: string | number) => {
  try {
    localStorage.setItem(key, JSON.stringify({ ...readMap(key), [boardId]: value }));
  } catch (err) {
    console.error(err);
  }
};

export const getLastBoardId = (): number | null => {
  try {
    const id = Number(localStorage.getItem(LAST_BOARD_KEY));
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
};

export const getLastMob = (boardId: number): string | null => {
  const mob = readMap(LAST_MOB_KEY)[boardId];
  return typeof mob === 'string' && MOB_FORMAT.test(mob) ? mob : null;
};

/** Remembers a month that loaded successfully (never a month that does not exist yet). */
export const rememberMob = (boardId: number, mob: string) => {
  try {
    localStorage.setItem(LAST_BOARD_KEY, String(boardId));
  } catch (err) {
    console.error(err);
  }
  writeMapEntry(LAST_MOB_KEY, boardId, mob);
};

/** Month shown when the URL names none: the board's last viewed month, else the current month. */
export const defaultMob = (boardId: number | null) => (boardId && getLastMob(boardId)) || currentMob();

export const getLastCategoryId = (boardId: number): number | null => {
  const id = readMap(LAST_CATEGORY_KEY)[boardId];
  return typeof id === 'number' ? id : null;
};

export const rememberCategory = (boardId: number, categoryId: number) =>
  writeMapEntry(LAST_CATEGORY_KEY, boardId, categoryId);
