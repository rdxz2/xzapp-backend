import { createContext, useContext } from 'react';
import type { Project } from '../types';

export interface ProjectsContextValue {
  /** Active (not archived) projects, in display order */
  projects: Project[];
  loading: boolean;
  reload: () => void;
  setProjects: (projects: Project[]) => void;
}

export const ProjectsContext = createContext<ProjectsContextValue | null>(null);

export function useProjects(): ProjectsContextValue {
  const value = useContext(ProjectsContext);
  if (!value) throw new Error('useProjects must be used inside <ProjectsProvider>');
  return value;
}
