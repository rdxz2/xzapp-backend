import random

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models
from django.db.models.functions import Lower

MAX_DEPTH = 10

# Shared color pool for projects and tags created without an explicit color
COLOR_POOL = [
    '#f5222d', '#fa541c', '#fa8c16', '#faad14', '#fadb14',
    '#a0d911', '#52c41a', '#13c2c2', '#1677ff', '#2f54eb',
    '#722ed1', '#eb2f96', '#cf1322', '#d46b08', '#389e0d',
    '#08979c', '#0958d9', '#531dab', '#c41d7f', '#8c8c8c',
]

hex_color = RegexValidator(r'^#[0-9a-fA-F]{6}$', 'Use a #rrggbb color.')


def random_color() -> str:
    return random.choice(COLOR_POOL)


class Project(models.Model):
    name = models.CharField(max_length=100)
    emoji = models.CharField(max_length=16, blank=True, default='')
    color = models.CharField(max_length=7, default=random_color, validators=[hex_color])
    is_archived = models.BooleanField(default=False)
    position = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position', 'id']

    def __str__(self):
        return self.name


class Tag(models.Model):
    name = models.CharField(max_length=50)
    color = models.CharField(max_length=7, default=random_color, validators=[hex_color])
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(Lower('name'), name='tag_name_unique_ci'),
        ]

    def __str__(self):
        return self.name


class Task(models.Model):
    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name='tasks')
    # Deleting a task cascades to its whole subtree
    parent = models.ForeignKey('self', null=True, blank=True, on_delete=models.CASCADE, related_name='children')
    # 1 = top-level task of a project, MAX_DEPTH = deepest allowed level
    depth = models.PositiveSmallIntegerField(default=1, validators=[MinValueValidator(1), MaxValueValidator(MAX_DEPTH)])
    title = models.CharField(max_length=500)
    description = models.TextField(blank=True, default='')  # markdown
    deadline = models.DateTimeField(null=True, blank=True)
    # False = an all-day deadline (stored as the end of that local day, shown without a time)
    deadline_has_time = models.BooleanField(default=True)
    # 1 = highest (Todoist p1), 4 = none
    priority = models.PositiveSmallIntegerField(default=4, validators=[MinValueValidator(1), MaxValueValidator(4)])
    is_completed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)
    position = models.IntegerField(default=0)
    tags = models.ManyToManyField(Tag, blank=True, related_name='tasks')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['position', 'id']
        indexes = [
            models.Index(fields=['project', 'parent', 'position']),
            models.Index(fields=['is_completed', 'deadline']),
        ]

    def __str__(self):
        return self.title


class Comment(models.Model):
    """A note on a task, written by a client or by an agent through the MCP server. A task can have many."""

    task = models.ForeignKey(Task, on_delete=models.CASCADE, related_name='comments')
    # Who wrote it: Todo is not scoped per user (any logged-in user sees it all), so this is one of the two users of
    # services.comment_author()
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name='todo_comments')
    # True when it was written through the MCP server (an AI agent)
    is_mcp = models.BooleanField(default=False)
    body = models.TextField()  # markdown
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['task', 'created_at'])]

    def __str__(self):
        return f'Comment {self.pk} on task {self.task_id}'
