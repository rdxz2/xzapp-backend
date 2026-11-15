import { useEffect, useState, type ReactNode } from 'react';
import { CLIENT_ID } from '../api';
import { TodoLiveContext } from '../hooks/liveContext';

/**
 * One SSE connection per tab. Events from this tab's own writes are ignored; bursts (e.g. an MCP
 * create_tasks) are debounced 300 ms. EventSource reconnects on its own.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const source = new EventSource('/api/todo/events/');
    let timer: number | undefined;
    source.onmessage = (e) => {
      const { client } = JSON.parse(e.data) as { client: string };
      if (client === CLIENT_ID) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setVersion((v) => v + 1), 300);
    };
    return () => {
      source.close();
      window.clearTimeout(timer);
    };
  }, []);
  return <TodoLiveContext.Provider value={version}>{children}</TodoLiveContext.Provider>;
}
