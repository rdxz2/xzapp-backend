"""MCP server exposing the Todo app (projects -> tasks -> subtasks, tags) to Claude over stdio."""

import os
from datetime import date, datetime, time, timedelta, tzinfo
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import BaseModel, Field

from .client import request

MAX_DEPTH = 10

mcp = MCPServer(
    name='todo',
    instructions=(
        'Personal todo list. Structure: project -> task -> subtask (tasks nest up to 10 levels). '
        'Every task has a title, optional markdown description, optional deadline, priority p1 (highest) to p4 (none, '
        'the default), tags, and a completed flag. Ids are integers. Use list_projects to find project ids, '
        'get_task or get_project_tree to see a hierarchy, and today_tasks / upcoming_tasks for what is due. '
        'Tasks have comments (markdown, many per task): use add_comment to record why a task was skipped, how it was '
        'resolved, or any other note about it, rather than rewriting its description; get_task and list_comments '
        'show them. Comments you add are flagged is_mcp; you can only edit or delete those, never the user\'s own. '
        'Deadlines are given as ISO 8601: a date (YYYY-MM-DD) means all day, a datetime without an offset is local time. '
        'Convert natural language ("next friday 5pm") to ISO yourself before calling. '
        'This server is used from any folder: when creating tasks from another codebase, put the useful context '
        '(repo name, file paths, links) in the markdown description so the task stands on its own.'
    ),
)


# ---------- time helpers ----------

def _local_tz() -> tzinfo:
    name = os.environ.get('TODO_TZ')
    if name:
        return ZoneInfo(name)
    return datetime.now().astimezone().tzinfo  # type: ignore[return-value]


def _now() -> datetime:
    return datetime.now(_local_tz())


def _parse_deadline(value: str) -> tuple[str, bool]:
    """ISO date or datetime -> (aware ISO datetime, has_time). A bare date is all day (end of that local day)."""
    value = value.strip()
    try:
        if len(value) == 10:
            day = date.fromisoformat(value)
            return datetime.combine(day, time(23, 59, 59), _local_tz()).isoformat(), False
        moment = datetime.fromisoformat(value)
    except ValueError as exc:
        raise ToolError(f'Invalid deadline "{value}": use YYYY-MM-DD or YYYY-MM-DDTHH:MM (ISO 8601).') from exc
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=_local_tz())
    return moment.isoformat(), True


def _bound(value: str) -> str:
    """Filter bound: a bare date means the start of that local day."""
    if len(value.strip()) == 10:
        try:
            return datetime.combine(date.fromisoformat(value.strip()), time(0), _local_tz()).isoformat()
        except ValueError as exc:
            raise ToolError(f'Invalid date "{value}": use YYYY-MM-DD.') from exc
    return _parse_deadline(value)[0]


def _start_of_today() -> datetime:
    return _now().replace(hour=0, minute=0, second=0, microsecond=0)


# ---------- output shaping ----------

def _project(p: dict) -> dict:
    return {
        'id': p['id'],
        'name': p['name'],
        'emoji': p['emoji'],
        'color': p['color'],
        'archived': p['is_archived'],
        'tasks': {
            'pending': p['pending_count'],
            'completed': p['completed_count'],
            'overdue': p['overdue_count'],
            'total': p['total_count'],
        },
    }


def _task(t: dict, *, with_description: bool = False) -> dict:
    deadline = None
    if t['deadline']:
        local = datetime.fromisoformat(t['deadline']).astimezone(_local_tz())
        deadline = local.date().isoformat() if not t['deadline_has_time'] else local.isoformat(timespec='minutes')
    out: dict[str, Any] = {
        'id': t['id'],
        'title': t['title'],
        'project': {'id': t['project'], 'name': t['project_detail']['name']},
        'parent_id': t['parent'],
        'path': ' > '.join([t['project_detail']['name'], *[a['title'] for a in t['ancestors']]]),
        'depth': t['depth'],
        'priority': f"p{t['priority']}",
        'deadline': deadline,
        'overdue': bool(t['deadline'] and not t['is_completed'] and datetime.fromisoformat(t['deadline']) < _now()),
        'completed': t['is_completed'],
        'tags': [tag['name'] for tag in t['tags']],
        'subtasks': f"{t['child_done_count']}/{t['child_count']} done" if t['child_count'] else None,
    }
    if t['comment_count']:
        out['comment_count'] = t['comment_count']
    if with_description:
        out['description'] = t['description']
    elif t['description']:
        out['has_description'] = True
    return out


def _comment(c: dict) -> dict:
    def local(value: str) -> str:
        return datetime.fromisoformat(value).astimezone(_local_tz()).isoformat(timespec='minutes')

    return {
        'id': c['id'],
        'task_id': c['task'],
        'author': c['user']['name'],
        'is_mcp': c['is_mcp'],
        'body': c['body'],
        'created_at': local(c['created_at']),
        'updated_at': local(c['updated_at']),
    }


def _tag_id(name: str) -> int:
    wanted = name.strip().lstrip('@').lower()
    for tag in request('GET', '/tags/'):
        if tag['name'].lower() == wanted:
            return tag['id']
    raise ToolError(f'No tag named "{name}". Use list_tags to see the tags.')


Completion = Literal['open', 'completed', 'all']
_COMPLETED = {'open': 'false', 'completed': 'true', 'all': 'all'}


# ---------- projects ----------

@mcp.tool()
def list_projects(include_archived: bool = False) -> dict:
    """List projects with their task counts (pending, completed, overdue)."""
    projects = request('GET', '/projects/', params={'archived': 'all' if include_archived else 'false'})
    return {'projects': [_project(p) for p in projects]}


@mcp.tool()
def create_project(
    name: str,
    emoji: Annotated[str, Field(description='Optional emoji shown on the project card')] = '',
    color: Annotated[str | None, Field(description='#rrggbb; random when omitted')] = None,
) -> dict:
    """Create a project."""
    body: dict[str, Any] = {'name': name, 'emoji': emoji}
    if color:
        body['color'] = color
    return _project(request('POST', '/projects/', json=body))


@mcp.tool()
def update_project(
    project_id: int,
    name: str | None = None,
    emoji: str | None = None,
    color: Annotated[str | None, Field(description='#rrggbb')] = None,
    archived: bool | None = None,
) -> dict:
    """Rename, re-emoji, recolor, archive or unarchive a project. Only the given fields change."""
    body = {'name': name, 'emoji': emoji, 'color': color, 'is_archived': archived}
    body = {k: v for k, v in body.items() if v is not None}
    if not body:
        raise ToolError('Nothing to update.')
    return _project(request('PATCH', f'/projects/{project_id}/', json=body))


@mcp.tool()
def delete_project(project_id: int) -> str:
    """Permanently delete a project and ALL of its tasks. Confirm with the user first."""
    request('DELETE', f'/projects/{project_id}/')
    return f'Project {project_id} deleted.'


@mcp.tool()
def reorder_projects(project_ids: list[int]) -> str:
    """Set the display order of projects (ids in the new order)."""
    request('POST', '/projects/reorder/', json={'ids': project_ids})
    return 'Projects reordered.'


# ---------- tasks ----------

@mcp.tool()
def list_tasks(
    project_id: Annotated[int | None, Field(description='Only tasks of this project (any level unless top_level_only)')] = None,
    parent_id: Annotated[int | None, Field(description='Only the direct subtasks of this task')] = None,
    top_level_only: Annotated[bool, Field(description='With project_id: only top-level tasks')] = False,
    status: Completion = 'open',
    tag: Annotated[str | None, Field(description='Tag name, with or without @')] = None,
    priority: Annotated[int | None, Field(ge=1, le=4, description='1 = p1 (highest) ... 4 = none')] = None,
    search: Annotated[str | None, Field(description='Text in the title or description')] = None,
    deadline_before: Annotated[str | None, Field(description='ISO date/datetime, exclusive')] = None,
    deadline_after: Annotated[str | None, Field(description='ISO date/datetime, inclusive')] = None,
    has_deadline: bool | None = None,
) -> dict:
    """Find tasks with any combination of filters. Without project/parent it searches all active projects."""
    params: dict[str, Any] = {
        'project': project_id,
        'parent': parent_id if parent_id is not None else ('root' if top_level_only and project_id else None),
        'completed': _COMPLETED[status],
        'tag': _tag_id(tag) if tag else None,
        'priority': priority,
        'q': search,
        'has_deadline': None if has_deadline is None else str(has_deadline).lower(),
    }
    if deadline_before:
        params['deadline_before'] = _bound(deadline_before)
    if deadline_after:
        params['deadline_after'] = _bound(deadline_after)
    tasks = request('GET', '/tasks/', params=params)
    return {'count': len(tasks), 'tasks': [_task(t) for t in tasks]}


@mcp.tool()
def get_task(task_id: int) -> dict:
    """A task with its description, breadcrumb path, comments and direct subtasks (open and completed)."""
    task = request('GET', f'/tasks/{task_id}/')
    children = request('GET', '/tasks/', params={'parent': task_id})
    comments = request('GET', '/comments/', params={'task': task_id}) if task['comment_count'] else []
    return {
        **_task(task, with_description=True),
        'comments': [_comment(c) for c in comments],
        'children': [_task(c) for c in children],
    }


@mcp.tool()
def get_project_tree(
    project_id: int,
    include_completed: bool = False,
    max_depth: Annotated[int, Field(ge=1, le=MAX_DEPTH)] = MAX_DEPTH,
) -> dict:
    """The whole task hierarchy of a project as a nested outline (titles, ids, priority, deadline, status)."""
    project = request('GET', f'/projects/{project_id}/')
    completed = 'all' if include_completed else 'false'

    def node(t: dict, depth: int) -> dict:
        out = {
            'id': t['id'],
            'title': t['title'],
            'priority': f"p{t['priority']}",
            'deadline': _task(t)['deadline'],
            'completed': t['is_completed'],
            'tags': [tag['name'] for tag in t['tags']],
        }
        if t['child_count']:
            out['subtasks_done'] = f"{t['child_done_count']}/{t['child_count']}"
            if depth < max_depth:
                kids = request('GET', '/tasks/', params={'parent': t['id'], 'completed': completed})
                out['children'] = [node(k, depth + 1) for k in kids]
        return out

    roots = request('GET', '/tasks/', params={'project': project_id, 'parent': 'root', 'completed': completed})
    return {'project': _project(project), 'tasks': [node(t, 1) for t in roots]}


@mcp.tool()
def create_task(
    title: str,
    project_id: Annotated[int | None, Field(description='Project for a top-level task')] = None,
    parent_id: Annotated[int | None, Field(description='Parent task for a subtask (its project is used)')] = None,
    description: Annotated[str, Field(description='Markdown')] = '',
    deadline: Annotated[str | None, Field(description='YYYY-MM-DD (all day) or YYYY-MM-DDTHH:MM (local time)')] = None,
    priority: Annotated[int, Field(ge=1, le=4, description='1 = p1 (highest) ... 4 = none')] = 4,
    tags: Annotated[list[str] | None, Field(description='Tag names; new tags are created automatically')] = None,
) -> dict:
    """Create a task in a project, or a subtask under parent_id (max nesting 10 levels). Appended at the end."""
    if project_id is None and parent_id is None:
        raise ToolError('Give project_id (top-level task) or parent_id (subtask).')
    body: dict[str, Any] = {'title': title, 'description': description, 'priority': priority, 'tag_names': tags or []}
    if parent_id is not None:
        body['parent'] = parent_id
    else:
        body['project'] = project_id
    if deadline:
        body['deadline'], body['deadline_has_time'] = _parse_deadline(deadline)
    return _task(request('POST', '/tasks/', json=body), with_description=True)


class NewTask(BaseModel):
    title: str
    project_id: int | None = None
    parent_id: int | None = None
    description: str = ''
    deadline: str | None = Field(default=None, description='YYYY-MM-DD (all day) or YYYY-MM-DDTHH:MM (local time)')
    priority: int = Field(default=4, ge=1, le=4)
    tags: list[str] | None = None


@mcp.tool()
def create_tasks(tasks: list[NewTask]) -> dict:
    """Create several tasks at once, in order (e.g. a checklist of subtasks under one parent)."""
    return {'created': [create_task(**item.model_dump()) for item in tasks]}


@mcp.tool()
def update_task(
    task_id: int,
    title: str | None = None,
    description: Annotated[str | None, Field(description='Markdown; replaces the whole description')] = None,
    deadline: Annotated[str | None, Field(description='YYYY-MM-DD (all day) or YYYY-MM-DDTHH:MM (local time)')] = None,
    clear_deadline: bool = False,
    priority: Annotated[int | None, Field(ge=1, le=4)] = None,
    tags: Annotated[list[str] | None, Field(description='Replaces all tags; [] removes them')] = None,
    completed: bool | None = None,
) -> dict:
    """Change a task's fields. Only the given fields change. Use move_task to change its project or parent."""
    body: dict[str, Any] = {}
    if title is not None:
        body['title'] = title
    if description is not None:
        body['description'] = description
    if clear_deadline:
        body['deadline'] = None
    elif deadline:
        body['deadline'], body['deadline_has_time'] = _parse_deadline(deadline)
    if priority is not None:
        body['priority'] = priority
    if tags is not None:
        body['tag_names'] = tags
    if completed is not None:
        body['is_completed'] = completed
    if not body:
        raise ToolError('Nothing to update.')
    return _task(request('PATCH', f'/tasks/{task_id}/', json=body), with_description=True)


@mcp.tool()
def complete_task(task_id: int, completed: bool = True) -> dict:
    """Mark a task completed (or reopen it with completed=false). Subtasks are not touched."""
    return _task(request('PATCH', f'/tasks/{task_id}/', json={'is_completed': completed}))


@mcp.tool()
def move_task(
    task_id: int,
    parent_id: Annotated[int | None, Field(description='New parent task; omit to make it top-level')] = None,
    project_id: Annotated[int | None, Field(description='Project when moving to the top level')] = None,
) -> dict:
    """Move a task with its whole subtree under another task, or to the top level of a project."""
    if parent_id is None and project_id is None:
        raise ToolError('Give parent_id, or project_id to move it to the top level.')
    body = {'parent': parent_id} if parent_id is not None else {'parent': None, 'project': project_id}
    return _task(request('POST', f'/tasks/{task_id}/move/', json=body))


@mcp.tool()
def reorder_tasks(task_ids: Annotated[list[int], Field(description='Sibling task ids in the new order')]) -> str:
    """Reorder sibling tasks (same parent, or top level of the same project). Unlisted siblings keep their slots."""
    request('POST', '/tasks/reorder/', json={'ids': task_ids})
    return 'Tasks reordered.'


@mcp.tool()
def delete_task(task_id: int) -> str:
    """Permanently delete a task and its whole subtree. Confirm with the user first when it has subtasks."""
    request('DELETE', f'/tasks/{task_id}/')
    return f'Task {task_id} and its subtasks deleted.'


@mcp.tool()
def today_tasks() -> dict:
    """Open tasks that are overdue or due today, across all active projects."""
    start = _start_of_today()
    tasks = request('GET', '/tasks/', params={
        'completed': 'false',
        'deadline_before': (start + timedelta(days=1)).isoformat(),
    })
    overdue = [_task(t) for t in tasks if datetime.fromisoformat(t['deadline']) < start]
    today = [_task(t) for t in tasks if datetime.fromisoformat(t['deadline']) >= start]
    return {'date': start.date().isoformat(), 'overdue': overdue, 'today': today}


@mcp.tool()
def upcoming_tasks(days: Annotated[int, Field(ge=1, le=90)] = 7) -> dict:
    """Open tasks due in the next `days` days (from today), grouped by day, plus anything overdue."""
    start = _start_of_today()
    tasks = request('GET', '/tasks/', params={
        'completed': 'false',
        'deadline_before': (start + timedelta(days=days)).isoformat(),
    })
    overdue: list[dict] = []
    by_day: dict[str, list[dict]] = {}
    for t in tasks:
        local = datetime.fromisoformat(t['deadline']).astimezone(_local_tz())
        if local < start:
            overdue.append(_task(t))
        else:
            by_day.setdefault(local.date().isoformat(), []).append(_task(t))
    return {'overdue': overdue, 'days': by_day}


# ---------- comments ----------

@mcp.tool()
def list_comments(task_id: int) -> dict:
    """All comments of a task, newest first (author, is_mcp = written through this server, markdown body)."""
    comments = request('GET', '/comments/', params={'task': task_id})
    return {'count': len(comments), 'comments': [_comment(c) for c in comments]}


@mcp.tool()
def add_comment(task_id: int, body: Annotated[str, Field(description='Markdown')]) -> dict:
    """Add a comment to a task, e.g. why it was skipped, how it was resolved, or a progress note.

    A task can have many comments; the comment is flagged is_mcp. It does not change the task itself:
    use complete_task / update_task for that.
    """
    return _comment(request('POST', '/comments/', json={'task': task_id, 'body': body}))


@mcp.tool()
def update_comment(comment_id: int, body: Annotated[str, Field(description='Markdown; replaces the whole comment')]) -> dict:
    """Rewrite a comment added through this server (is_mcp). The user's own comments cannot be changed."""
    return _comment(request('PATCH', f'/comments/{comment_id}/', json={'body': body}))


@mcp.tool()
def delete_comment(comment_id: int) -> str:
    """Delete a comment added through this server (is_mcp). The user's own comments cannot be deleted."""
    request('DELETE', f'/comments/{comment_id}/')
    return f'Comment {comment_id} deleted.'


# ---------- tags ----------

@mcp.tool()
def list_tags() -> dict:
    """All tags with their colors and task counts."""
    return {
        'tags': [
            {'id': t['id'], 'name': t['name'], 'color': t['color'], 'open_tasks': t['open_task_count'], 'tasks': t['task_count']}
            for t in request('GET', '/tags/')
        ]
    }


@mcp.tool()
def create_tag(name: str, color: Annotated[str | None, Field(description='#rrggbb; random when omitted')] = None) -> dict:
    """Create a tag (tasks also create tags automatically when given a new tag name)."""
    body = {'name': name, **({'color': color} if color else {})}
    return request('POST', '/tags/', json=body)


@mcp.tool()
def update_tag(tag_id: int, name: str | None = None, color: Annotated[str | None, Field(description='#rrggbb')] = None) -> dict:
    """Rename or recolor a tag."""
    body = {k: v for k, v in {'name': name, 'color': color}.items() if v is not None}
    if not body:
        raise ToolError('Nothing to update.')
    return request('PATCH', f'/tags/{tag_id}/', json=body)


@mcp.tool()
def delete_tag(tag_id: int) -> str:
    """Delete a tag; it is removed from its tasks (the tasks stay)."""
    request('DELETE', f'/tags/{tag_id}/')
    return f'Tag {tag_id} deleted.'
