import { createContext, useContext } from 'react';
import type { UserSettings } from '../types';

export interface AppSettings {
  /** Expenses below this absolute amount render grey (not shaded) */
  expenseShadeMin: number;
  /** Expenses at or above this absolute amount render the darkest red */
  expenseShadeMax: number;
  /** Income below this amount renders grey (not shaded) */
  incomeShadeMin: number;
  /** Income at or above this amount renders the darkest green */
  incomeShadeMax: number;
}

/** Used until the backend settings load (mirrors the model defaults) */
export const DEFAULT_SETTINGS: AppSettings = {
  expenseShadeMin: 0,
  expenseShadeMax: 1000000,
  incomeShadeMin: 0,
  incomeShadeMax: 1000000,
};

export const fromApiSettings = (data: UserSettings): AppSettings => ({
  expenseShadeMin: Number(data.expense_shade_min),
  expenseShadeMax: Number(data.expense_shade_max),
  incomeShadeMin: Number(data.income_shade_min),
  incomeShadeMax: Number(data.income_shade_max),
});

export interface SettingsContextValue {
  settings: AppSettings;
  loaded: boolean;
  /** Optimistically applies and persists settings; resolves false (and reverts) on failure */
  updateSettings: (next: AppSettings) => Promise<boolean>;
}

export const SettingsContext = createContext<SettingsContextValue>({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  updateSettings: async () => false,
});

/** Global user preferences, stored on the backend (`/api/settings/`). */
export const useSettings = () => useContext(SettingsContext);
