import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { DateAdapter, MAT_DATE_FORMATS, MAT_NATIVE_DATE_FORMATS } from '@angular/material/core';
import { dateOnly, IsoDateAdapter } from '../../shared/iso-date-adapter';
import { finalize } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { EmployeePicker } from '../../shared/employee-picker';
import { errorMessage } from '../../shared/api-error';
import { PRIORITIES, Priority, STATUSES, Status, TaskInput } from './task.models';
import { TaskService } from './task.service';
import { UnsavedChanges } from '../../core/unsaved-changes';

@Component({
  selector: 'app-task-form',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    EmployeePicker,
    MatDatepickerModule,
  ],
  providers: [
    { provide: DateAdapter, useClass: IsoDateAdapter },
    {
      provide: MAT_DATE_FORMATS,
      useValue: {
        ...MAT_NATIVE_DATE_FORMATS,
        display: { ...MAT_NATIVE_DATE_FORMATS.display, dateInput: 'input' },
      },
    },
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-form.html',
})
export class TaskForm {
  readonly auth = inject(AuthService);
  private api = inject(TaskService);
  private destroyRef = inject(DestroyRef);
  private router = inject(Router);
  readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id')) || null;
  readonly statuses = STATUSES;
  readonly priorities = PRIORITIES;
  readonly busy = signal(false);
  readonly loading = signal(!!this.id);
  readonly unavailable = signal(false);
  readonly error = signal('');
  readonly assigneeName = signal('');
  readonly uncertain = signal(false);
  readonly fieldErrors = signal<Record<string, string>>({});
  originalDate = '';
  readonly form = new FormGroup({
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200), Validators.pattern(/\S/)],
    }),
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(5000)],
    }),
    assigned_to: new FormControl<number | null>(null, Validators.required),
    priority: new FormControl<Priority>('Medium', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    status: new FormControl<Status>('Pending', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    due_date: new FormControl<Date | null>(null, {
      validators: [
        Validators.required,
        (control) =>
          control.value &&
          dateOnly(control.value) < (this.auth.user()?.today ?? '') &&
          dateOnly(control.value) !== this.originalDate
            ? { past: true }
            : null,
      ],
    }),
  });
  private markSaved = inject(UnsavedChanges).track(
    () => this.form.getRawValue(),
    () => this.busy(),
  );
  constructor() {
    if (this.id)
      this.api
        .get(this.id)
        .pipe(takeUntilDestroyed())
        .subscribe({
          next: (task) => {
            this.originalDate = task.due_date;
            this.assigneeName.set(task.assigned_to_name);
            this.form.patchValue({ ...task, due_date: new Date(`${task.due_date}T00:00:00`) });
            this.markSaved();
            this.loading.set(false);
          },
          error: (e: unknown) => {
            this.error.set(errorMessage(e));
            this.unavailable.set(true);
            this.loading.set(false);
          },
        });
  }
  get minimumDate() {
    const minimum =
      this.originalDate && this.originalDate < (this.auth.user()?.today ?? '')
        ? this.originalDate
        : (this.auth.user()?.today ?? '');
    return minimum ? new Date(`${minimum}T00:00:00`) : null;
  }
  readonly allowedDate = (date: Date | null) =>
    !date ||
    dateOnly(date) >= (this.auth.user()?.today ?? '') ||
    dateOnly(date) === this.originalDate;
  submit() {
    if (this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const values = this.form.getRawValue();
    if (values.assigned_to === null) return;
    const input: TaskInput = {
      ...values,
      assigned_to: values.assigned_to,
      due_date: dateOnly(values.due_date),
      title: values.title.trim(),
    };
    this.busy.set(true);
    this.error.set('');
    this.fieldErrors.set({});
    this.uncertain.set(false);
    (this.id ? this.api.update(this.id, input) : this.api.create(input))
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => {
          this.markSaved();
          this.busy.set(false);
          void this.router.navigateByUrl('/tasks');
        },
        error: (e: unknown) => {
          this.error.set(errorMessage(e, true));
          this.uncertain.set(e instanceof HttpErrorResponse && (e.status === 0 || e.status >= 500));
          if (
            e instanceof HttpErrorResponse &&
            e.status === 400 &&
            e.error &&
            typeof e.error === 'object'
          ) {
            const fields: Record<string, string> = {};
            for (const [key, value] of Object.entries(e.error)) {
              fields[key] = Array.isArray(value) ? value.join(' ') : String(value);
              this.form.get(key)?.setErrors({ server: true });
            }
            this.fieldErrors.set(fields);
          }
        },
      });
  }
}
