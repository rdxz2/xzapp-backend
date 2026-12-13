from django.contrib import admin
from django.urls import path, include

# Everything lives under /api/: the load balancer routes /api/* here and every other path to the Flutter web app
urlpatterns = [
    path('api/admin/', admin.site.urls),
    path('api/auth/', include('accounts.urls')),
    path('api/finance/', include('finance.urls')),
    path('api/todo/', include('todo.urls')),
    path('api/grocery/', include('grocery.urls')),
    path('api/knowledge/', include('knowledge.urls')),
    path('api/asset/', include('asset.urls')),
]
