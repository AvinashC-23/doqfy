from django.conf import settings
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect, ensure_csrf_cookie
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer, TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken

from tasks.models import Employee
from tasks.permissions import is_manager

from .serializers import AccessSerializer, SessionSerializer

COOKIE = "doqfy_refresh"


class LoginThrottle(AnonRateThrottle):
    scope = "login"


@method_decorator(csrf_protect, name="dispatch")
class CookieAuthView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


@method_decorator(ensure_csrf_cookie, name="dispatch")
class CsrfView(CookieAuthView):
    @extend_schema(responses={204: None})
    def get(self, request):
        return Response(status=204)


class LoginView(CookieAuthView):
    throttle_classes = [LoginThrottle]

    @extend_schema(request=TokenObtainPairSerializer, responses=AccessSerializer)
    def post(self, request):
        serializer = TokenObtainPairSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        response = Response({"access": serializer.validated_data["access"]})
        response.set_cookie(
            COOKIE,
            serializer.validated_data["refresh"],
            max_age=int(settings.SIMPLE_JWT["REFRESH_TOKEN_LIFETIME"].total_seconds()),
            httponly=True,
            secure=not settings.LOCAL_HTTP,
            samesite="Lax",
            path="/api/auth/",
        )
        return response

    def get_authenticate_header(self, request):
        return 'Bearer realm="api"'


class RefreshView(CookieAuthView):
    @extend_schema(request=None, responses=AccessSerializer)
    def post(self, request):
        token = request.COOKIES.get(COOKIE)
        if not token:
            return Response({"detail": "Please sign in."}, status=401)
        serializer = TokenRefreshSerializer(data={"refresh": token})
        try:
            serializer.is_valid(raise_exception=True)
        except TokenError:
            return Response({"detail": "Session expired. Please sign in again."}, status=401)
        return Response({"access": serializer.validated_data["access"]})

    def get_authenticate_header(self, request):
        return 'Bearer realm="api"'


class LogoutView(CookieAuthView):
    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        token = request.COOKIES.get(COOKIE)
        if token:
            try:
                RefreshToken(token).blacklist()
            except TokenError:
                pass
        response = Response(status=204)
        response.delete_cookie(COOKIE, path="/api/auth/", samesite="Lax")
        return response


class SessionView(APIView):
    @extend_schema(responses=SessionSerializer)
    def get(self, request):
        employee_id = (
            Employee.objects.filter(user=request.user).values_list("id", flat=True).first()
        )
        response = Response(
            {
                "id": request.user.id,
                "name": request.user.get_full_name() or request.user.username,
                "role": "manager"
                if is_manager(request.user)
                else "employee"
                if employee_id
                else "unassigned",
                "employee_id": employee_id,
                "today": timezone.localdate(),
            }
        )
        response["Cache-Control"] = "no-store"
        return response
