import { useState } from 'react';

const read = (key: string) => {
  try {
    return localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
};

const write = (key: string, value: boolean) => {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* storage unavailable */
  }
};

/** A boolean remembered per device in localStorage (false until set). Returns `[value, set, toggle]`. */
export function useLocalStorageFlag(key: string) {
  const [value, setValue] = useState(() => read(key));
  const set = (next: boolean) => {
    setValue(next);
    write(key, next);
  };
  return [value, set, () => set(!value)] as const;
}
