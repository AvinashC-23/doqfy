from django.conf import settings
from django.contrib.postgres.indexes import GinIndex, OpClass
from django.db import models
from django.db.models.functions import Lower, Upper


class Employee(models.Model):
    name = models.CharField(max_length=120)
    email = models.EmailField(max_length=254)
    must_change_password = models.BooleanField(default=False)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="employee",
    )

    class Meta:
        ordering = ["-id"]
        constraints = [models.UniqueConstraint(Lower("email"), name="employee_email_ci_unique")]

    def save(self, *args, **kwargs):
        self.email = self.email.strip().lower()
        self.name = self.name.strip()
        return super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class Task(models.Model):
    class Priority(models.TextChoices):
        LOW = "Low"
        MEDIUM = "Medium"
        HIGH = "High"

    class Status(models.TextChoices):
        PENDING = "Pending"
        IN_PROGRESS = "In Progress"
        COMPLETED = "Completed"

    title = models.CharField(max_length=200)
    description = models.TextField(blank=True, default="", max_length=5000)
    assigned_to = models.ForeignKey(Employee, on_delete=models.PROTECT, related_name="tasks")
    priority = models.CharField(max_length=6, choices=Priority.choices, default=Priority.MEDIUM)
    status = models.CharField(max_length=11, choices=Status.choices, default=Status.PENDING)
    due_date = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(priority__in=["Low", "Medium", "High"]),
                name="task_valid_priority",
            ),
            models.CheckConstraint(
                condition=models.Q(status__in=["Pending", "In Progress", "Completed"]),
                name="task_valid_status",
            ),
            models.CheckConstraint(
                condition=models.Q(title__regex=r"\S"), name="task_nonblank_title"
            ),
        ]
        indexes = [
            models.Index(fields=["assigned_to", "-id"], name="task_assignee_cursor"),
            models.Index(fields=["status", "-id"], name="task_status_cursor"),
            GinIndex(OpClass(Upper("title"), name="gin_trgm_ops"), name="task_title_search"),
        ]

    def __str__(self):
        return self.title
