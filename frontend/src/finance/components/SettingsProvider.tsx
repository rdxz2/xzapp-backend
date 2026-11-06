import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSettings, updateSettings as patchSettings } from '../api';
import { SettingsContext, DEFAULT_SETTINGS, fromApiSettings } from '../hooks/useSettings';
import type { AppSettings } from '../hooks/useSettings';
import { useFeedback } from '../hooks/useFeedback';
import { firstFieldError } from '../utils/apiError';

export const SettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const message = useFeedback();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    let ignore = false;
    getSettings()
      .then((data) => {
        if (ignore) return;
        setSettings(fromApiSettings(data));
        setLoaded(true);
      })
      .catch((err: unknown) => {
        if (ignore) return;
        console.error(err);
        // Fall back to defaults so the UI still renders
        setLoaded(true);
      });
    return () => {
      ignore = true;
    };
  }, []);

  const updateSettings = useCallback(
    async (next: AppSettings) => {
      const previous = settingsRef.current;
      setSettings(next);
      try {
        const saved = await patchSettings({
          expense_shade_min: next.expenseShadeMin,
          expense_shade_max: next.expenseShadeMax,
          income_shade_min: next.incomeShadeMin,
          income_shade_max: next.incomeShadeMax,
        });
        setSettings(fromApiSettings(saved));
        return true;
      } catch (err: unknown) {
        console.error(err);
        setSettings(previous);
        message.error(
          firstFieldError(
            err,
            ['expense_shade_min', 'expense_shade_max', 'income_shade_min', 'income_shade_max'],
            'Failed to save settings'
          )
        );
        return false;
      }
    },
    [message]
  );

  const value = useMemo(() => ({ settings, loaded, updateSettings }), [settings, loaded, updateSettings]);

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
};
