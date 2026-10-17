import dayjs from 'dayjs';

/**
 * Monthly Transactions URLs are `/transactions/<boardId>/<YYYY-MM>`. `/`, `/transactions` and any shorter form
 * resolve to the last viewed board and month. Legacy links (`/transactions/<kanban|table>/<boardId>/<mob>` from
 * the removed view switch, and `/kanban/<boardId>/<mob>`) resolve to the same board and month.
 */
const TRANSACTIONS_PATH = /^\/transactions(?:\/(\d+)(?:\/([^/]+))?)?\/?$/;
const LEGACY_PATH = /^\/(?:transactions\/(?:kanban|table)|kanban)(?:\/(\d+)(?:\/([^/]+))?)?\/?$/;
const MOB_FORMAT = /^\d{4}-(0[1-9]|1[0-2])$/;

// Keys predate the rename to Monthly Transactions; kept so devices keep their last board, month and mobile category
const LAST_BOARD_KEY = 'kanban.lastBoardId';
const LAST_MOB_KEY = 'kanban.lastMobByBoard';
const LAST_CATEGORY_KEY = 'kanban.lastCategoryByBoard';

export const currentMob = () => dayjs().format('YYYY-MM');

/** "October 2026" */
export const monthLabel = (mob: string) => dayjs(`${mob}-01`).format('MMMM YYYY');

export const nextMob = (mob: string) => dayjs(`${mob}-01`).add(1, 'month').format('YYYY-MM');

export const transactionsPath = (boardId: number, mob: string) => `/transactions/${boardId}/${mob}`;

export const isTransactionsPath = (path: string) => path === '/' || TRANSACTIONS_PATH.test(path) || LEGACY_PATH.test(path);

export interface TransactionsLocation {
  boardId: number | null;
  /** Null when missing or malformed */
  mob: string | null;
}

/** Board and month named by a Monthly Transactions (or legacy) path; null for other paths. */
export const parseTransactionsPath = (path: string): TransactionsLocation | null => {
  if (path === '/') return { boardId: null, mob: null };
  const match = TRANSACTIONS_PATH.exec(path) ?? LEGACY_PATH.exec(path);
  if (!match) return null;
  const [, boardId, mob] = match;
  return {
    boardId: boardId ? Number(boardId) : null,
    mob: mob && MOB_FORMAT.test(mob) ? mob : null,
  };
};

// Per-device memory of the last board, month (per board) and mobile category filter (per board).
// Storage can be unavailable (private mode, blocked site data), so every access is guarded.
const readMap = (key: string): Record<string, string | number | null> => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string | number | null>) : {};
  } catch {
    return {};
  }
};

const writeMapEntry = (key: string, boardId: number, value: string | number | null) => {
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

/** Category the mobile list was last filtered to on this board (null: all categories). */
export const getLastCategoryId = (boardId: number): number | null => {
  const id = readMap(LAST_CATEGORY_KEY)[boardId];
  return typeof id === 'number' ? id : null;
};

export const rememberCategory = (boardId: number, categoryId: number | null) =>
  writeMapEntry(LAST_CATEGORY_KEY, boardId, categoryId);
