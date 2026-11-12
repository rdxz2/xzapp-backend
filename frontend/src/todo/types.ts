// Mirrors backend/todo/serializers.py

export interface Project {
  id: number;
  name: string;
  emoji: string;
  color: string;
  is_archived: boolean;
  position: number;
  total_count: number;
  completed_count: number;
  pending_count: number;
  overdue_count: number;
  created_at: string;
  updated_at: string;
}

export type ProjectInput = Partial<Pick<Project, 'name' | 'emoji' | 'color' | 'is_archived'>>;

export interface ProjectBrief {
  id: number;
  name: string;
  emoji: string;
  color: string;
  is_archived: boolean;
}

export interface TagBrief {
  id: number;
  name: string;
  color: string;
}

export interface Tag extends TagBrief {
  task_count: number;
  open_task_count: number;
  created_at: string;
}

export interface TaskAncestor {
  id: number;
  title: string;
}

/** 1 = highest (Todoist p1), 4 = none */
export type Priority = 1 | 2 | 3 | 4;

export interface Task {
  id: number;
  project: number;
  project_detail: ProjectBrief;
  parent: number | null;
  depth: number;
  ancestors: TaskAncestor[];
  title: string;
  description: string;
  deadline: string | null;
  /** false = all-day deadline (stored as the end of that local day) */
  deadline_has_time: boolean;
  priority: Priority;
  is_completed: boolean;
  completed_at: string | null;
  position: number;
  tags: TagBrief[];
  child_count: number;
  child_done_count: number;
  comment_count: number;
  created_at: string;
  updated_at: string;
}

export interface TaskInput {
  project?: number;
  parent?: number | null;
  title?: string;
  description?: string;
  deadline?: string | null;
  deadline_has_time?: boolean;
  priority?: Priority;
  is_completed?: boolean;
  tag_names?: string[];
}

export interface TaskFilters {
  project?: number;
  parent?: number | 'root';
  completed?: 'true' | 'false' | 'all';
  deadline_before?: string;
  deadline_after?: string;
  has_deadline?: 'true' | 'false';
  tag?: number;
  priority?: Priority;
  q?: string;
  limit?: number;
}

export interface CommentUser {
  id: number;
  username: string;
  /** Full name, or the username when the user has none */
  name: string;
}

export interface Comment {
  id: number;
  task: number;
  user: CommentUser;
  /** Written through the MCP server (an AI agent) */
  is_mcp: boolean;
  /** Markdown */
  body: string;
  created_at: string;
  updated_at: string;
}

export const MAX_DEPTH = 10;
