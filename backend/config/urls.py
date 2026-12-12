from django.contrib import admin
from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.urls import include, path
from django.views.decorators.http import require_GET


@require_GET
def health(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except DatabaseError:
        return JsonResponse({"status": "unavailable"}, status=503)
    return JsonResponse({"status": "ok"})


urlpatterns = [path("admin/", admin.site.urls), path("api/health/", health)]
urlpatterns += [path("api/auth/", include("accounts.urls"))]
urlpatterns += [path("api/", include("tasks.urls"))]

handler404 = "config.errors.not_found"
handler500 = "config.errors.server_error"
