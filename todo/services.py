"""Business logic for projects, tasks and tags. Views stay thin and call into here."""

from collections.abc import Iterable, Sequence

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, F, Max, Q, QuerySet
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from .models import MAX_DEPTH, Comment, Project, Tag, Task, random_color


# ---------- querysets ----------

def project_queryset() -> QuerySet[Project]:
    """Project stats count a task as done when it or any ancestor is completed (completion never
    cascades on the tasks themselves; only these counts see subtasks of a completed task as done)."""
    now = timezone.now()
    done = Q()
    for level in range(MAX_DEPTH):  # the task itself, then up to MAX_DEPTH - 1 ancestors
        done |= Q(**{f'tasks__{"parent__" * level}is_completed': True})
    late = Q(tasks__deadline__lt=now)
    return Project.objects.annotate(
        total_count=Count('tasks', distinct=True),
        completed_count=Count('tasks', filter=done, distinct=True),
        pending_count=F('total_count') - F('completed_count'),
        overdue_count=Count('tasks', filter=late, distinct=True) - Count('tasks', filter=late & done, distinct=True),
    ).order_by('position', 'id')  # Meta.ordering is ignored on aggregated querysets


def tag_queryset() -> QuerySet[Tag]:
    return Tag.objects.annotate(
        task_count=Count('tasks', distinct=True),
        open_task_count=Count('tasks', filter=Q(tasks__is_completed=False), distinct=True),
    ).order_by('name')


def task_queryset() -> QuerySet[Task]:
    return (
        Task.objects.select_related('project')
        .prefetch_related('tags')
        .annotate(
            child_count=Count('children', distinct=True),
            child_done_count=Count('children', filter=Q(children__is_completed=True), distinct=True),
            comment_count=Count('comments', distinct=True),
        )
        .order_by('position', 'id')
    )


# ---------- tree helpers ----------

def ancestors_map(tasks: Iterable[Task]) -> dict[int, list[dict]]:
    """For each task, its ancestors from the top-level task down to its parent: [{id, title}, ...]."""
    tasks = list(tasks)
    known: dict[int, tuple[int | None, str]] = {t.id: (t.parent_id, t.title) for t in tasks}
    missing = {t.parent_id for t in tasks if t.parent_id and t.parent_id not in known}
    # One query per tree level, at most MAX_DEPTH
    while missing:
        rows = list(Task.objects.filter(id__in=missing).values_list('id', 'parent_id', 'title'))
        missing = set()
        for task_id, parent_id, title in rows:
            known[task_id] = (parent_id, title)
        for _, parent_id, _ in rows:
            if parent_id and parent_id not in known:
                missing.add(parent_id)
    result = {}
    for t in tasks:
        chain = []
        current = t.parent_id
        while current:
            next_parent, title = known[current]
            chain.append({'id': current, 'title': title})
            current = next_parent
        result[t.id] = list(reversed(chain))
    return result


def descendant_ids(task: Task) -> list[int]:
    ids: list[int] = []
    level = [task.id]
    while level:
        level = list(Task.objects.filter(parent_id__in=level).values_list('id', flat=True))
        ids.extend(level)
    return ids


def subtree_height(task: Task) -> int:
    """Number of levels in the subtree rooted at task (1 = no children)."""
    ids = descendant_ids(task)
    if not ids:
        return 1
    deepest = Task.objects.filter(id__in=ids).aggregate(m=Max('depth'))['m']
    return deepest - task.depth + 1


def next_position(project_id: int, parent_id: int | None) -> int:
    current = Task.objects.filter(project_id=project_id, parent_id=parent_id).aggregate(m=Max('position'))['m']
    return 0 if current is None else current + 1


# ---------- tags ----------

def resolve_tags(names: Sequence[str]) -> list[Tag]:
    """Find tags by name (case-insensitive), creating missing ones with a random color."""
    tags: list[Tag] = []
    seen: set[str] = set()
    for raw in names:
        name = raw.strip().lstrip('@').strip()
        if not name or name.lower() in seen:
            continue
        if len(name) > 50:
            raise ValidationError({'tags': [f'Tag "{name[:20]}..." is longer than 50 characters.']})
        seen.add(name.lower())
        tag = Tag.objects.filter(name__iexact=name).first()
        if tag is None:
            tag = Tag.objects.create(name=name, color=random_color())
        tags.append(tag)
    return tags


# ---------- tasks ----------

def place_new_task(*, project: Project | None, parent: Task | None) -> dict:
    """Validate where a new task goes and return its project, depth and position."""
    if parent is not None:
        if project is not None and project.id != parent.project_id:
            raise ValidationError({'project': ['Project must match the parent task project.']})
        project = parent.project
        depth = parent.depth + 1
        if depth > MAX_DEPTH:
            raise ValidationError({'parent': [f'Tasks can be nested at most {MAX_DEPTH} levels deep.']})
    else:
        if project is None:
            raise ValidationError({'project': ['A project or a parent task is required.']})
        depth = 1
    return {
        'project': project,
        'depth': depth,
        'position': next_position(project.id, parent.id if parent else None),
    }


def set_completed(task: Task, completed: bool) -> None:
    """Completing a task never touches its children (the parent's progress bar shows what is left)."""
    if task.is_completed == completed:
        return
    task.is_completed = completed
    task.completed_at = timezone.now() if completed else None


def complete_finished_parents(task: Task) -> None:
    """After `task` is completed, complete its open parent once every sibling is done, then repeat
    one level up (the parent's completion may finish the grandparent)."""
    parent = task.parent
    while parent is not None and not parent.is_completed and not parent.children.filter(is_completed=False).exists():
        set_completed(parent, True)
        parent.save(update_fields=['is_completed', 'completed_at', 'updated_at'])
        parent = parent.parent


@transaction.atomic
def move_task(task: Task, *, parent: Task | None, project: Project | None) -> Task:
    """Move a task (and its subtree) under another parent, or to the top level of a project."""
    if parent is not None:
        if parent.id == task.id or parent.id in descendant_ids(task):
            raise ValidationError({'parent': ['A task cannot be moved under itself or its subtasks.']})
        new_project = parent.project
        new_depth = parent.depth + 1
    else:
        if project is None:
            raise ValidationError({'project': ['A project is required when moving to the top level.']})
        new_project = project
        new_depth = 1

    if new_depth + subtree_height(task) - 1 > MAX_DEPTH:
        raise ValidationError({'parent': [f'Moving here would nest tasks deeper than {MAX_DEPTH} levels.']})

    new_parent_id = parent.id if parent else None
    if task.parent_id == new_parent_id and task.project_id == new_project.id:
        return task

    shift = new_depth - task.depth
    sub_ids = descendant_ids(task)
    if sub_ids:
        Task.objects.filter(id__in=sub_ids).update(project=new_project, depth=F('depth') + shift)
    task.project = new_project
    task.parent = parent
    task.depth = new_depth
    task.position = next_position(new_project.id, new_parent_id)
    task.save()
    return task


def _reorder(siblings: list, ids: Sequence[int], label: str) -> list:
    """Apply a new order for a subset of siblings (e.g. only the visible, open ones).

    The given items keep the slots they occupied in the full sibling list, in the new order;
    everything is then renumbered 0..n.
    """
    by_id = {s.id: s for s in siblings}
    if len(set(ids)) != len(ids) or any(i not in by_id for i in ids):
        raise ValidationError({'ids': [f'All ids must be distinct {label} of the same list.']})
    wanted = set(ids)
    slots = [index for index, s in enumerate(siblings) if s.id in wanted]
    ordered = list(siblings)
    for slot, item_id in zip(slots, ids):
        ordered[slot] = by_id[item_id]
    changed = []
    for position, item in enumerate(ordered):
        if item.position != position:
            item.position = position
            changed.append(item)
    return changed


@transaction.atomic
def reorder_tasks(ids: Sequence[int]) -> None:
    if not ids:
        return
    first = Task.objects.filter(id=ids[0]).first()
    if first is None:
        raise ValidationError({'ids': ['Unknown task.']})
    siblings = list(Task.objects.filter(project_id=first.project_id, parent_id=first.parent_id).order_by('position', 'id'))
    Task.objects.bulk_update(_reorder(siblings, ids, 'sibling tasks'), ['position'])


@transaction.atomic
def reorder_projects(ids: Sequence[int]) -> None:
    siblings = list(Project.objects.order_by('position', 'id'))
    Project.objects.bulk_update(_reorder(siblings, ids, 'projects'), ['position'])


def next_project_position() -> int:
    current = Project.objects.aggregate(m=Max('position'))['m']
    return 0 if current is None else current + 1


# ---------- comments ----------

# Todo is not scoped per user (requests only need a token): comments written by a client belong to HUMAN_USERNAME,
# comments written through the MCP server to MCP_USERNAME. Both users are created on first use (rename them in the
# Django admin).
HUMAN_USERNAME = 'me'
MCP_USERNAME = 'mcp'
_AUTHOR_NAMES = {HUMAN_USERNAME: 'Me', MCP_USERNAME: 'MCP'}

# Header the MCP server sends on every request (mcp/src/todo_mcp/client.py)
CLIENT_HEADER = 'X-Todo-Client'


def is_mcp_request(request) -> bool:
    return request.headers.get(CLIENT_HEADER, '').strip().lower() == 'mcp'


def comment_author(is_mcp: bool):
    """The user a new comment belongs to, created (without a usable password) when missing."""
    username = MCP_USERNAME if is_mcp else HUMAN_USERNAME
    User = get_user_model()
    user = User.objects.filter(username=username).first()
    if user is None:
        user = User(username=username, first_name=_AUTHOR_NAMES[username])
        user.set_unusable_password()
        user.save()
    return user


def comment_queryset() -> QuerySet[Comment]:
    return Comment.objects.select_related('user').order_by('-created_at', '-id')


def check_comment_writable(comment: Comment, *, by_mcp: bool) -> None:
    """The MCP server may only edit or delete comments written through it; other clients may change any."""
    if by_mcp and not comment.is_mcp:
        raise PermissionDenied('Only comments written through the MCP server can be changed through it.')
