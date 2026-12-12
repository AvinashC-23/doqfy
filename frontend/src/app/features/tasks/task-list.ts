import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatDialog } from '@angular/material/dialog';
import {
  catchError,
  combineLatest,
  debounceTime,
  distinctUntilChanged,
  finalize,
  of,
  startWith,
  Subject,
  switchMap,
} from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { EmployeePicker } from '../../shared/employee-picker';
import { errorMessage } from '../../shared/api-error';
import { cursorFrom } from '../employees/employee.service';
import { Page, PRIORITIES, STATUSES, Task } from './task.models';
import { TaskService } from './task.service';

@Component({
  selector: 'app-task-list',
  imports: [
    RouterLink,
    DatePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    EmployeePicker,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-list.html',
})
export class TaskList {
  readonly auth = inject(AuthService);
  private api = inject(TaskService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private dialog = inject(MatDialog);
  readonly states = STATUSES;
  readonly priorities = PRIORITIES;
  readonly form = inject(NonNullableFormBuilder).group({ search: '', status: '', priority: '' });
  readonly page = signal<Page<Task> | null>(null);
  readonly busy = signal(false);
  readonly deleting = signal<number | null>(null);
  readonly error = signal('');
  readonly employee = signal<number | null>(null);
  readonly showPeople = signal(false);
  private reload = new Subject<void>();
  constructor() {
    this.form.valueChanges
      .pipe(
        debounceTime(300),
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.filters());
    combineLatest([this.route.queryParamMap, this.reload.pipe(startWith(undefined))])
      .pipe(
        switchMap(([query]) => {
          const params: Record<string, string> = {};
          for (const key of ['search', 'status', 'priority', 'assigned_to', 'cursor']) {
            const value = query.get(key);
            if (value) params[key] = value;
          }
          this.form.setValue(
            {
              search: query.get('search') ?? '',
              status: query.get('status') ?? '',
              priority: query.get('priority') ?? '',
            },
            { emitEvent: false },
          );
          this.employee.set(query.get('assigned_to') ? Number(query.get('assigned_to')) : null);
          this.busy.set(true);
          this.error.set('');
          return this.api.list(params).pipe(
            catchError((e: unknown) => {
              this.error.set(errorMessage(e));
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((page) => {
        this.page.set(page);
        this.busy.set(false);
        if (page && page.results.length === 0 && this.route.snapshot.queryParamMap.has('cursor'))
          this.go(null);
      });
  }
  filters() {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ...this.form.getRawValue(), assigned_to: this.employee(), cursor: null },
    });
  }
  selectEmployee(id: number | null) {
    this.employee.set(id);
    this.filters();
  }
  go(url: string | null) {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParamsHandling: 'merge',
      queryParams: { cursor: cursorFrom(url) || null },
    });
  }
  reset() {
    this.form.reset();
    this.employee.set(null);
    this.filters();
  }
  retry() {
    this.reload.next();
  }
  remove(task: Task) {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          title: 'Delete this task?',
          message: `“${task.title}” will be permanently removed.`,
        },
        width: '420px',
      })
      .afterClosed()
      .subscribe((confirmed) => {
        if (!confirmed || this.deleting()) return;
        this.deleting.set(task.id);
        this.api
          .delete(task.id)
          .pipe(finalize(() => this.deleting.set(null)))
          .subscribe({
            next: () => this.retry(),
            error: (e: unknown) => this.error.set(errorMessage(e, true)),
          });
      });
  }
}
