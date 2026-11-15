import axios from 'axios';
import type { Comment, Project, ProjectInput, Tag, Task, TaskFilters, TaskInput } from './types';

// Identifies this tab so live updates skip its own writes (must not be 'mcp', which the MCP server sends)
export const CLIENT_ID = `web-${Math.random().toString(36).slice(2)}`;

const http = axios.create({ baseURL: '/api/todo', headers: { 'X-Todo-Client': CLIENT_ID } });

// Projects
export const getProjects = (archived: 'true' | 'false' | 'all' = 'false') =>
  http.get<Project[]>('/projects/', { params: { archived } }).then((r) => r.data);
export const getProject = (id: number) => http.get<Project>(`/projects/${id}/`).then((r) => r.data);
export const createProject = (data: ProjectInput) => http.post<Project>('/projects/', data).then((r) => r.data);
export const updateProject = (id: number, data: ProjectInput) =>
  http.patch<Project>(`/projects/${id}/`, data).then((r) => r.data);
export const deleteProject = (id: number) => http.delete(`/projects/${id}/`);
export const reorderProjects = (ids: number[]) => http.post('/projects/reorder/', { ids });

// Tags
export const getTags = () => http.get<Tag[]>('/tags/').then((r) => r.data);
export const getTag = (id: number) => http.get<Tag>(`/tags/${id}/`).then((r) => r.data);
export const updateTag = (id: number, data: Partial<Pick<Tag, 'name' | 'color'>>) =>
  http.patch<Tag>(`/tags/${id}/`, data).then((r) => r.data);
export const deleteTag = (id: number) => http.delete(`/tags/${id}/`);

// Tasks
export const getTasks = (filters: TaskFilters) => http.get<Task[]>('/tasks/', { params: filters }).then((r) => r.data);
export const getTask = (id: number) => http.get<Task>(`/tasks/${id}/`).then((r) => r.data);
export const createTask = (data: TaskInput) => http.post<Task>('/tasks/', data).then((r) => r.data);
export const updateTask = (id: number, data: TaskInput) => http.patch<Task>(`/tasks/${id}/`, data).then((r) => r.data);
export const deleteTask = (id: number) => http.delete(`/tasks/${id}/`);
export const moveTask = (id: number, target: { parent: number | null; project?: number }) =>
  http.post<Task>(`/tasks/${id}/move/`, target).then((r) => r.data);
export const reorderTasks = (ids: number[]) => http.post('/tasks/reorder/', { ids });

// Comments (the author is set by the backend: UI requests write as the human user)
export const getComments = (task: number) => http.get<Comment[]>('/comments/', { params: { task } }).then((r) => r.data);
export const createComment = (task: number, body: string) =>
  http.post<Comment>('/comments/', { task, body }).then((r) => r.data);
export const updateComment = (id: number, body: string) =>
  http.patch<Comment>(`/comments/${id}/`, { body }).then((r) => r.data);
export const deleteComment = (id: number) => http.delete(`/comments/${id}/`);

/** First DRF validation message of a failed request, or a generic fallback. */
export function errorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError(err)) {
    const data: unknown = err.response?.data;
    const first = (value: unknown): string | undefined => {
      if (typeof value === 'string') return value;
      if (Array.isArray(value)) return first(value[0]);
      if (value && typeof value === 'object') return first(Object.values(value)[0]);
      return undefined;
    };
    return first(data) ?? err.message ?? fallback;
  }
  return fallback;
}
