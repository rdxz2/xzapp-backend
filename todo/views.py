import json

from django.db.models import F, Q
from django.http import StreamingHttpResponse
from django.utils.dateparse import parse_datetime
from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, renderer_classes
from rest_framework.renderers import BaseRenderer, JSONRenderer
from rest_framework.exceptions import ValidationError
from rest_framework.request import Request
from rest_framework.response import Response

from . import events as live_events
from . import services
from .models import Task
from .serializers import (
    CommentSerializer,
    MoveTaskSerializer,
    ProjectSerializer,
    ReorderSerializer,
    TagSerializer,
    TaskSerializer,
)

TRUE_VALUES = ('1', 'true', 'yes')


def _bool_param(request: Request, name: str) -> bool | None:
    """'true'/'false' -> bool, missing or 'all' -> None."""
    raw = request.query_params.get(name)
    if raw is None or raw == 'all':
        return None
    return raw.lower() in TRUE_VALUES


def _datetime_param(request: Request, name: str):
    raw = request.query_params.get(name)
    if not raw:
        return None
    value = parse_datetime(raw.replace(' ', '+'))
    if value is None:
        raise ValidationError({name: ['Use an ISO 8601 datetime with an offset.']})
    return value


class ProjectViewSet(viewsets.ModelViewSet):
    """Projects with task stats. `?archived=true` lists archived ones, `?archived=all` everything."""

    serializer_class = ProjectSerializer

    def get_queryset(self):
        qs = services.project_queryset()
        if self.action == 'list':
            archived = self.request.query_params.get('archived', 'false')
            if archived != 'all':
                qs = qs.filter(is_archived=archived.lower() in TRUE_VALUES)
        return qs

    def _respond(self, instance, code=status.HTTP_200_OK):
        fresh = self.get_queryset().get(pk=instance.pk)
        return Response(self.get_serializer(fresh).data, status=code)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return self._respond(serializer.save(), status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=kwargs.get('partial', False))
        serializer.is_valid(raise_exception=True)
        return self._respond(serializer.save())

    @action(detail=False, methods=['post'])
    def reorder(self, request):
        serializer = ReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.reorder_projects(serializer.validated_data['ids'])
        return Response(status=status.HTTP_204_NO_CONTENT)


class TagViewSet(viewsets.ModelViewSet):
    serializer_class = TagSerializer

    def get_queryset(self):
        return services.tag_queryset()


class TaskViewSet(viewsets.ModelViewSet):
    """Tasks.

    List filters (combine freely):
    - `project=<id>` and `parent=<id>|root`: direct children of a task, or the top-level tasks of a project
    - `completed=true|false|all` (default all)
    - `deadline_before` / `deadline_after`: ISO datetimes (before is exclusive, after inclusive)
    - `has_deadline=true|false`, `tag=<id>`, `priority=<1-4>`
    - `q=<words>`: every word must appear in the title or the description (case-insensitive); open tasks come first
    - `limit=<n>`: at most n tasks
    - `include_archived=true` to include tasks of archived projects in cross-project lists
    Sibling lists are ordered by position; any deadline or cross-project list by deadline, then priority.
    """

    serializer_class = TaskSerializer

    def get_queryset(self):
        qs = services.task_queryset()
        if self.action != 'list':
            return qs
        params = self.request.query_params
        project = params.get('project')
        parent = params.get('parent')
        if project:
            qs = qs.filter(project_id=project)
        if parent == 'root':
            qs = qs.filter(parent__isnull=True)
        elif parent:
            qs = qs.filter(parent_id=parent)
        if not project and not parent and not _bool_param(self.request, 'include_archived'):
            qs = qs.filter(project__is_archived=False)

        completed = _bool_param(self.request, 'completed')
        if completed is not None:
            qs = qs.filter(is_completed=completed)
        has_deadline = _bool_param(self.request, 'has_deadline')
        if has_deadline is not None:
            qs = qs.filter(deadline__isnull=not has_deadline)
        before = _datetime_param(self.request, 'deadline_before')
        after = _datetime_param(self.request, 'deadline_after')
        if before:
            qs = qs.filter(deadline__lt=before)
        if after:
            qs = qs.filter(deadline__gte=after)
        if params.get('tag'):
            qs = qs.filter(tags__id=params['tag'])
        if params.get('priority'):
            qs = qs.filter(priority=params['priority'])
        if params.get('q'):
            for word in params['q'].split():
                qs = qs.filter(Q(title__icontains=word) | Q(description__icontains=word))

        if parent:
            order = ['position', 'id']
        else:
            order = [F('deadline').asc(nulls_last=True), 'priority', 'project__position', 'position', 'id']
        qs = qs.order_by('is_completed', *order) if params.get('q') else qs.order_by(*order)
        if params.get('limit'):
            qs = qs[: int(params['limit'])]
        return qs

    def list(self, request, *args, **kwargs):
        tasks = list(self.get_queryset())
        context = {**self.get_serializer_context(), 'ancestors': services.ancestors_map(tasks)}
        return Response(TaskSerializer(tasks, many=True, context=context).data)

    def _respond(self, instance: Task, code=status.HTTP_200_OK):
        fresh = services.task_queryset().get(pk=instance.pk)
        return Response(self.get_serializer(fresh).data, status=code)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        return self._respond(serializer.save(), status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        serializer = self.get_serializer(self.get_object(), data=request.data, partial=kwargs.get('partial', False))
        serializer.is_valid(raise_exception=True)
        return self._respond(serializer.save())

    @action(detail=True, methods=['post'])
    def move(self, request, pk=None):
        """Body: `{"parent": <id>}` to nest under a task, or `{"parent": null, "project": <id>}` for top level."""
        task = self.get_object()
        serializer = MoveTaskSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        services.move_task(task, parent=data.get('parent'), project=data.get('project'))
        return self._respond(task)

    @action(detail=False, methods=['post'])
    def reorder(self, request):
        """Body: `{"ids": [...]}`, sibling task ids in their new order (a subset keeps the others' slots)."""
        serializer = ReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.reorder_tasks(serializer.validated_data['ids'])
        return Response(status=status.HTTP_204_NO_CONTENT)


class CommentViewSet(viewsets.ModelViewSet):
    """Task comments. List needs `?task=<id>` (newest first).

    The author is not sent by the client: requests carrying the `X-Todo-Client: mcp` header (the MCP server)
    write as the MCP user with `is_mcp = true` and may only edit or delete MCP comments; any other request
    writes as the human user.
    """

    serializer_class = CommentSerializer
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        qs = services.comment_queryset()
        if self.action == 'list':
            task = self.request.query_params.get('task')
            if not task or not task.isdigit():
                raise ValidationError({'task': ['Give the task id: ?task=<id>.']})
            qs = qs.filter(task_id=task)
        return qs

    def perform_create(self, serializer):
        by_mcp = services.is_mcp_request(self.request)
        serializer.save(user=services.comment_author(by_mcp), is_mcp=by_mcp)

    def perform_update(self, serializer):
        services.check_comment_writable(serializer.instance, by_mcp=services.is_mcp_request(self.request))
        serializer.save()

    def perform_destroy(self, instance):
        services.check_comment_writable(instance, by_mcp=services.is_mcp_request(self.request))
        instance.delete()


class EventStreamRenderer(BaseRenderer):
    """Lets clients ask for `text/event-stream`; only error responses (e.g. 401) are rendered here, as JSON."""

    media_type = 'text/event-stream'
    format = 'event-stream'

    def render(self, data, accepted_media_type=None, renderer_context=None):
        return json.dumps(data)


@api_view(['GET'])
@renderer_classes([JSONRenderer, EventStreamRenderer])
def events(request):
    """Server-Sent Events stream of todo writes (see `todo/events.py`); clients reload their views on each event.
    A DRF view so it needs a token like every other endpoint."""
    return StreamingHttpResponse(
        live_events.stream(),
        content_type='text/event-stream',
        headers={'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no'},
    )
