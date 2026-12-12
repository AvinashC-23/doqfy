from django.http import JsonResponse


def not_found(request, exception):
    return JsonResponse({"detail": "Not found."}, status=404)


def server_error(request):
    return JsonResponse(
        {
            "detail": "An unexpected error occurred.",
            "request_id": getattr(request, "request_id", None),
        },
        status=500,
    )


def csrf_failure(request, reason=""):
    return JsonResponse(
        {"detail": "Security token missing or invalid. Reload and try again."}, status=403
    )
