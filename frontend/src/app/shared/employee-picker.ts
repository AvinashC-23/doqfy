import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatButtonModule } from '@angular/material/button';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  of,
  startWith,
  Subject,
  switchMap,
} from 'rxjs';
import { EmployeeService, cursorFrom } from '../features/employees/employee.service';
import { Employee, Page } from '../features/tasks/task.models';

@Component({
  selector: 'app-employee-picker',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="employee-picker">
    <mat-form-field appearance="outline"
      ><mat-label>Find employee</mat-label
      ><input matInput [formControl]="search" placeholder="Search name or email" /></mat-form-field
    ><mat-form-field appearance="outline" floatLabel="always"
      ><mat-label>{{ label() }}</mat-label
      ><mat-select
        [required]="!allowAll()"
        [value]="value()"
        (selectionChange)="selected.emit($event.value)"
        ><mat-option [value]="null">{{
          allowAll() ? 'All employees' : 'Select an employee'
        }}</mat-option>
        @for (person of choices(); track person.id) {
          <mat-option [value]="person.id">{{ person.name }}</mat-option>
        }</mat-select
      ><mat-hint>{{
        busy() ? 'Loading employees…' : 'Search to find an employee'
      }}</mat-hint></mat-form-field
    >
    @if (error()) {
      <p role="alert" class="field-error">{{ error() }}</p>
    }
    @if (page()?.previous || page()?.next) {
      <div class="picker-paging">
        <button
          mat-button
          type="button"
          [disabled]="!page()?.previous || busy()"
          (click)="move(page()?.previous ?? null)"
        >
          Previous employees</button
        ><button
          mat-button
          type="button"
          [disabled]="!page()?.next || busy()"
          (click)="move(page()?.next ?? null)"
        >
          Next employees
        </button>
      </div>
    }
  </div>`,
})
export class EmployeePicker {
  value = input<number | null>(null);
  label = input('Assigned employee');
  allowAll = input(false);
  selected = output<number | null>();
  search = new FormControl('', { nonNullable: true });
  readonly page = signal<Page<Employee> | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  private service = inject(EmployeeService);
  private selectedPerson = signal<Employee | null>(null);
  private moveTo = new Subject<string>();
  readonly choices = computed(() => {
    const rows = this.page()?.results ?? [];
    const person = this.selectedPerson();
    return person && !rows.some((r) => r.id === person.id) ? [person, ...rows] : rows;
  });
  constructor() {
    this.search.valueChanges
      .pipe(
        startWith(''),
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((search) =>
          this.moveTo.pipe(
            startWith(''),
            switchMap((cursor) => {
              this.busy.set(true);
              this.error.set('');
              return this.service.list(search, cursor).pipe(
                catchError(() => {
                  this.error.set('Employees could not be loaded. Try searching again.');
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
    effect((onCleanup) => {
      const id = this.value();
      if (!id) {
        this.selectedPerson.set(null);
        return;
      }
      const sub = this.service.get(id).subscribe({
        next: (person) => this.selectedPerson.set(person),
        error: () => this.selectedPerson.set(null),
      });
      onCleanup(() => sub.unsubscribe());
    });
  }
  move(url: string | null) {
    this.moveTo.next(cursorFrom(url));
  }
}
