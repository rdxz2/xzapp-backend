import { createContext, useContext } from 'react';

/** Counter bumped whenever todo data changed elsewhere (another tab or the MCP server); `useLoader` refetches on it. */
export const TodoLiveContext = createContext(0);

export function useLiveVersion(): number {
  return useContext(TodoLiveContext);
}
