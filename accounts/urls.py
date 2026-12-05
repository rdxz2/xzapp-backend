from django.urls import path
from knox.views import LogoutView

from .views import GoogleLoginView, MeView

urlpatterns = [
    path('google/', GoogleLoginView.as_view(), name='auth-google'),
    path('me/', MeView.as_view(), name='auth-me'),
    path('logout/', LogoutView.as_view(), name='auth-logout'),
]
