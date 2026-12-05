from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import CommentViewSet, ProjectViewSet, TagViewSet, TaskViewSet, events

router = DefaultRouter()
router.register('projects', ProjectViewSet, basename='project')
router.register('tags', TagViewSet, basename='tag')
router.register('tasks', TaskViewSet, basename='task')
router.register('comments', CommentViewSet, basename='comment')

urlpatterns = [path('events/', events, name='todo-events'), *router.urls]
