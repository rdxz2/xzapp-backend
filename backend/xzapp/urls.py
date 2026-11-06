from django.contrib import admin
from django.urls import path, include

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/finance/', include('finance.urls')),
    path('api/todo/', include('todo.urls')),
]
