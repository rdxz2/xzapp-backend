import dayjs from 'dayjs';

export type TransactionsView = 'kanban' | 'table';

/**
 * Monthly Transactions URLs are `/transactions/<view>/<boardId>/<YYYY-MM>`. `/`, `/transactions` and any
 * shorter form resolve to the last viewed view, board and month; legacy `/kanban/<boardId>/<mob>` links
 * resolve to the Kanban view.
 */
const TRANSACTIONS_PATH = /^\/transactions(?:\/(kanban|table)(?:\/(\d+)(?:\/([^/]+))?)?)?\/?$/;
const LEGACY_KANBAN_PATH = /^\/kanban(?:\/(\d+)(?:\/([^/]+))?)?\/?$/;
const MOB_FORMAT = /^\d{4}-(0[1-9]|1[0-2])$/;

// Keys predate the rename to Monthly Transactions; kept so devices keep their last board, month and category
const LAST_BOARD_KEY = 'kanban.lastBoardId';
const LAST_MOB_KEY = 'kanban.lastMobByBoard';
const LAST_CATEGORY_KEY = 'kanban.lastCategoryByBoard';
const LAST_VIEW_KEY = 'transactions.lastView';

export const currentMob = () => dayjs().format('YYYY-MM');

export const transactionsPath = (view: TransactionsView, boardId: number, mob: string) =>
  `/transactions/${view}/${boardId}/${mob}`;

export const isTransactionsPath = (path: string) =>
  path === '/' || TRANSACTIONS_PATH.test(path) || LEGACY_KANBAN_PATH.test(path);

export interface TransactionsLocation {
  view: TransactionsView | null;
  boardId: number | null;
  /** Null when missing or malformed */
  mob: string | null;
}

/** View, board and month named by a Monthly Transactions (or legacy Kanban) path; null for other paths. */
export const parseTransactionsPath = (path: string): TransactionsLocation | null => {
  if (path === '/') return { view: null, boardId: null, mob: null };
  const build = (view: TransactionsView | null, boardId?: string, mob?: string): TransactionsLocation => ({
    view,
    boardId: boardId ? Number(boardId) : null,
    mob: mob && MOB_FORMAT.test(mob) ? mob : null,
  });
  const match = TRANSACTIONS_PATH.exec(path);
  if (match) return build((match[1] as TransactionsView | undefined) ?? null, match[2], match[3]);
  const legacy = LEGACY_KANBAN_PATH.exec(path);
  return legacy ? build('kanban', legacy[1], legacy[2]) : null;
};

// Per-device memory of the last view, board, month (per board) and mobile category (per board).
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

export const getLastView = (): TransactionsView => {
  try {
    return localStorage.getItem(LAST_VIEW_KEY) === 'table' ? 'table' : 'kanban';
  } catch {
    return 'kanban';
  }
};

export const rememberView = (view: TransactionsView) => {
  try {
    localStorage.setItem(LAST_VIEW_KEY, view);
  } catch (err) {
    console.error(err);
  }
};
