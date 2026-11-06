import { createContext, useContext } from 'react';

/** `compact` shows humanized amounts (e.g. 1.5 Mio); `full` shows the exact formatted amount */
export type AmountMode = 'compact' | 'full';

export interface AmountModeContextValue {
  amountMode: AmountMode;
  setAmountMode: (mode: AmountMode) => void;
}

export const AmountModeContext = createContext<AmountModeContextValue>({
  amountMode: 'compact',
  setAmountMode: () => {},
});

/** Per-device display preference for `HumanAmount`, persisted in localStorage. */
export const useAmountMode = () => useContext(AmountModeContext);
