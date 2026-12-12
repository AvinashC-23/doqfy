import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroupDirective,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatDialog } from '@angular/material/dialog';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  finalize,
  of,
  startWith,
  Subject,
  switchMap,
} from 'rxjs';
import { ConfirmDialog } from '../../shared/confirm-dialog';
import { errorMessage } from '../../shared/api-error';
import { AccountCredentials, Employee, Page } from '../tasks/task.models';
import { cursorFrom, EmployeeService } from './employee.service';
import { UnsavedChanges } from '../../core/unsaved-changes';

@Component({
  selector: 'app-employees',
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './employees.html',
})
export class Employees {
  private api = inject(EmployeeService);
  private dialog = inject(MatDialog);
  private destroyRef = inject(DestroyRef);
  private unsaved = inject(UnsavedChanges);
  private reload = new Subject<string>();
  private formDirective = viewChild(FormGroupDirective);
  readonly search = new FormControl('', { nonNullable: true });
  readonly page = signal<Page<Employee> | null>(null);
  readonly busy = signal(false);
  readonly saving = signal(false);
  readonly deleting = signal(false);
  readonly uncertain = signal(false);
  readonly fieldErrors = signal<Record<string, string>>({});
  readonly selected = signal<number | undefined>(undefined);
  readonly error = signal('');
  readonly formError = signal('');
  readonly saved = signal('');
  readonly credentials = signal<AccountCredentials | null>(null);
  readonly form = inject(NonNullableFormBuilder).group({
    name: ['', [Validators.required, Validators.maxLength(120), Validators.pattern(/\S/)]],
    email: ['', [Validators.required, Validators.email, Validators.maxLength(254)]],
  });
  private markSaved = this.unsaved.track(
    () => this.form.getRawValue(),
    () => this.saving() || this.deleting(),
  );
  constructor() {
    this.search.valueChanges
      .pipe(
        startWith(''),
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((search) =>
          this.reload.pipe(
            startWith(''),
            switchMap((cursor) => {
              this.busy.set(true);
              this.error.set('');
              return this.api.list(search, cursor).pipe(
                catchError((e: unknown) => {
                  this.error.set(errorMessage(e));
                  return of(null);
                }),
              );
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((page) => {
        this.page.set(page);
        this.busy.set(false);
      });
  }
  move(url: string | null) {
    this.reload.next(cursorFrom(url));
  }
  async edit(person: Employee) {
    if (!(await this.unsaved.confirmLeave()) || this.destroyRef.destroyed) return;
    this.selected.set(person.id);
    this.formDirective()?.resetForm({ name: person.name, email: person.email });
    this.markSaved();
    this.formError.set('');
    this.fieldErrors.set({});
    this.uncertain.set(false);
    this.saved.set('');
    document.getElementById('employee-name')?.focus();
  }
  reset() {
    this.selected.set(undefined);
    this.formDirective()?.resetForm();
    this.markSaved();
    this.formError.set('');
    this.fieldErrors.set({});
    this.uncertain.set(false);
    this.saved.set('');
  }
  async cancel() {
    if (await this.unsaved.confirmLeave()) this.reset();
  }
  submit() {
    if (this.saving() || this.deleting()) return;
    this.saved.set('');
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.saving.set(true);
    this.formError.set('');
    this.fieldErrors.set({});
    this.uncertain.set(false);
    this.api
      .save(this.form.getRawValue(), this.selected())
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (employee) => {
          this.reset();
          if (employee.account) this.credentials.set(employee.account);
          this.saved.set('Employee saved.');
          this.move(null);
        },
        error: (e: unknown) => {
          this.formError.set(errorMessage(e, true));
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
  createAccount(person: Employee) {
    if (this.saving() || this.deleting()) return;
    this.saving.set(true);
    this.error.set('');
    this.api
      .createAccount(person.id)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (account) => {
          this.credentials.set(account);
          this.move(null);
        },
        error: (e: unknown) => this.error.set(errorMessage(e, true)),
      });
  }
  remove(person: Employee) {
    this.dialog
      .open(ConfirmDialog, {
        data: {
          title: 'Delete this employee?',
          message: `Remove ${person.name}? Employees with assigned tasks cannot be deleted.`,
        },
        width: '420px',
      })
      .afterClosed()
      .subscribe((yes) => {
        if (!yes || this.deleting()) return;
        this.deleting.set(true);
        this.api
          .delete(person.id)
          .pipe(finalize(() => this.deleting.set(false)))
          .subscribe({
            next: () => {
              if (this.selected() === person.id) this.reset();
              this.move(null);
            },
            error: (e: unknown) => this.error.set(errorMessage(e, true)),
          });
      });
  }
}
