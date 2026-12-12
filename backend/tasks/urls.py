from rest_framework.routers import DefaultRouter

from .views import EmployeeViewSet, TaskViewSet

router = DefaultRouter()
router.register("employees", EmployeeViewSet, basename="employee")
router.register("tasks", TaskViewSet, basename="task")
urlpatterns = router.urls
