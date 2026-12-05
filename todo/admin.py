from django.contrib import admin

from .models import Comment, Project, Tag, Task


@admin.register(Project)
class ProjectAdmin(admin.ModelAdmin):
    list_display = ['id', 'emoji', 'name', 'is_archived', 'position']


@admin.register(Tag)
class TagAdmin(admin.ModelAdmin):
    list_display = ['id', 'name', 'color']


@admin.register(Task)
class TaskAdmin(admin.ModelAdmin):
    list_display = ['id', 'title', 'project', 'parent', 'depth', 'priority', 'deadline', 'is_completed']
    list_filter = ['project', 'is_completed', 'priority']
    search_fields = ['title']


@admin.register(Comment)
class CommentAdmin(admin.ModelAdmin):
    list_display = ['id', 'task', 'user', 'is_mcp', 'created_at']
    list_filter = ['is_mcp', 'user']
    search_fields = ['body']
