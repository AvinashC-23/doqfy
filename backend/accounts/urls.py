from django.urls import path

from .views import ChangePasswordView, CsrfView, LoginView, LogoutView, RefreshView, SessionView

urlpatterns = [
    path("csrf/", CsrfView.as_view()),
    path("login/", LoginView.as_view()),
    path("refresh/", RefreshView.as_view()),
    path("logout/", LogoutView.as_view()),
    path("me/", SessionView.as_view()),
    path("change-password/", ChangePasswordView.as_view()),
]
