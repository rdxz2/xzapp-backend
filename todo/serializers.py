from django.db import transaction
from rest_framework import serializers

from . import services
from .models import Comment, Project, Tag, Task


class ProjectSerializer(serializers.ModelSerializer):
    total_count = serializers.IntegerField(read_only=True, default=0)
    completed_count = serializers.IntegerField(read_only=True, default=0)
    pending_count = serializers.IntegerField(read_only=True, default=0)
    overdue_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Project
        fields = [
            'id', 'name', 'emoji', 'color', 'is_archived', 'position',
            'total_count', 'completed_count', 'pending_count', 'overdue_count',
            'created_at', 'updated_at',
        ]
        read_only_fields = ['position', 'created_at', 'updated_at']

    def validate_name(self, value: str) -> str:
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Name is required.')
        return value

    def create(self, validated_data):
        validated_data['position'] = services.next_project_position()
        return super().create(validated_data)


class TagSerializer(serializers.ModelSerializer):
    task_count = serializers.IntegerField(read_only=True, default=0)
    open_task_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = Tag
        fields = ['id', 'name', 'color', 'task_count', 'open_task_count', 'created_at']
        read_only_fields = ['created_at']

    def validate_name(self, value: str) -> str:
        value = value.strip().lstrip('@').strip()
        if not value:
            raise serializers.ValidationError('Name is required.')
        if ' ' in value:
            raise serializers.ValidationError('Tag names cannot contain spaces.')
        clash = Tag.objects.filter(name__iexact=value)
        if self.instance is not None:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError('A tag with this name already exists.')
        return value


class TagBriefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tag
        fields = ['id', 'name', 'color']


class ProjectBriefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Project
        fields = ['id', 'name', 'emoji', 'color', 'is_archived']


class TaskSerializer(serializers.ModelSerializer):
    """Read: full task with tags, progress and ancestors. Write: tags by name (`tag_names`), auto-created."""

    project = serializers.PrimaryKeyRelatedField(queryset=Project.objects.all(), required=False)
    parent = serializers.PrimaryKeyRelatedField(queryset=Task.objects.all(), required=False, allow_null=True)
    project_detail = ProjectBriefSerializer(source='project', read_only=True)
    tags = TagBriefSerializer(many=True, read_only=True)
    tag_names = serializers.ListField(
        child=serializers.CharField(max_length=60), write_only=True, required=False
    )
    child_count = serializers.IntegerField(read_only=True, default=0)
    child_done_count = serializers.IntegerField(read_only=True, default=0)
    comment_count = serializers.IntegerField(read_only=True, default=0)
    ancestors = serializers.SerializerMethodField()

    class Meta:
        model = Task
        fields = [
            'id', 'project', 'project_detail', 'parent', 'depth', 'ancestors',
            'title', 'description', 'deadline', 'deadline_has_time', 'priority',
            'is_completed', 'completed_at', 'position', 'tags', 'tag_names',
            'child_count', 'child_done_count', 'comment_count', 'created_at', 'updated_at',
        ]
        read_only_fields = ['depth', 'completed_at', 'position', 'created_at', 'updated_at']

    def get_ancestors(self, obj: Task) -> list[dict]:
        cached = self.context.get('ancestors')
        if cached is not None and obj.id in cached:
            return cached[obj.id]
        return services.ancestors_map([obj])[obj.id]

    def validate_title(self, value: str) -> str:
        value = value.strip()
        if not value:
            raise serializers.ValidationError('Title is required.')
        return value

    def validate(self, attrs):
        if self.instance is not None:
            for field in ('project', 'parent'):
                if field in attrs and attrs[field] != getattr(self.instance, field):
                    raise serializers.ValidationError(
                        {field: ['Use the move endpoint to change the project or parent of a task.']}
                    )
                attrs.pop(field, None)
        return attrs

    @transaction.atomic
    def create(self, validated_data):
        tag_names = validated_data.pop('tag_names', None)
        completed = validated_data.pop('is_completed', False)
        placement = services.place_new_task(
            project=validated_data.pop('project', None), parent=validated_data.get('parent')
        )
        task = Task(**validated_data, **placement)
        services.set_completed(task, completed)
        task.save()
        if tag_names:
            task.tags.set(services.resolve_tags(tag_names))
        return task

    @transaction.atomic
    def update(self, instance, validated_data):
        tag_names = validated_data.pop('tag_names', None)
        newly_completed = validated_data.get('is_completed') is True and not instance.is_completed
        if 'is_completed' in validated_data:
            services.set_completed(instance, validated_data.pop('is_completed'))
        task = super().update(instance, validated_data)
        if tag_names is not None:
            task.tags.set(services.resolve_tags(tag_names))
        if newly_completed:
            services.complete_finished_parents(task)
        return task


class MoveTaskSerializer(serializers.Serializer):
    parent = serializers.PrimaryKeyRelatedField(queryset=Task.objects.all(), allow_null=True, required=False)
    project = serializers.PrimaryKeyRelatedField(queryset=Project.objects.all(), required=False)


class ReorderSerializer(serializers.Serializer):
    ids = serializers.ListField(child=serializers.IntegerField(), allow_empty=False)


class CommentSerializer(serializers.ModelSerializer):
    """Write: `task` (on create only) and `body`. The author and `is_mcp` come from the request, never the body."""

    user = serializers.SerializerMethodField()

    class Meta:
        model = Comment
        fields = ['id', 'task', 'user', 'is_mcp', 'body', 'created_at', 'updated_at']
        read_only_fields = ['is_mcp', 'created_at', 'updated_at']

    def get_user(self, obj: Comment) -> dict:
        return {'id': obj.user_id, 'username': obj.user.username, 'name': obj.user.get_full_name() or obj.user.username}

    def validate_body(self, value: str) -> str:
        value = value.strip()
        if not value:
            raise serializers.ValidationError('A comment cannot be empty.')
        return value

    def validate(self, attrs):
        if self.instance is not None:
            if 'task' in attrs and attrs['task'] != self.instance.task:
                raise serializers.ValidationError({'task': ['A comment cannot move to another task.']})
            attrs.pop('task', None)
        return attrs
