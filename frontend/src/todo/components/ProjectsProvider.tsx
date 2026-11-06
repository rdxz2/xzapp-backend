import { useMemo, type ReactNode } from 'react';
import { getProjects } from '../api';
import type { Project } from '../types';
import { ProjectsContext } from '../hooks/projectsContext';
import { useLoader } from '../hooks/useLoader';

/** Holds the active projects shared by the sidebar and the projects page. */
export function ProjectsProvider({ children }: { children: ReactNode }) {
  const { data, loading, reload, setData } = useLoader(() => getProjects(), []);
  const value = useMemo(
    () => ({ projects: data ?? [], loading: loading && data === null, reload, setProjects: (p: Project[]) => setData(p) }),
    // setData is stable in behavior (it only calls setState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, loading, reload],
  );
  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>;
}
