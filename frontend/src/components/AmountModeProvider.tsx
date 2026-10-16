import { useEffect, useMemo, useState } from 'react';
import { AmountModeContext } from '../hooks/useAmountMode';
import type { AmountMode } from '../hooks/useAmountMode';

const STORAGE_KEY = 'amountMode';

export const AmountModeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [amountMode, setAmountMode] = useState<AmountMode>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'full' ? 'full' : 'compact';
    } catch {
      return 'compact';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, amountMode);
    } catch (err) {
      console.error(err);
    }
  }, [amountMode]);

  const value = useMemo(() => ({ amountMode, setAmountMode }), [amountMode]);

  return <AmountModeContext.Provider value={value}>{children}</AmountModeContext.Provider>;
};
