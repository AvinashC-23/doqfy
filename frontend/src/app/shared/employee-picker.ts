import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of, startWith, Subject, switchMap, timer } from 'rxjs';
import { EmployeeService, cursorFrom } from '../features/employees/employee.service';
import { Employee, Page } from '../features/tasks/task.models';

@Component({
  selector: 'app-employee-picker',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatAutocompleteModule,
    MatButtonModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="employee-picker">
    <mat-form-field appearance="outline">
      <mat-label>{{ label() }}</mat-label>
      <input
        matInput
        [formControl]="search"
        [matAutocomplete]="suggestions"
        [required]="!allowAll()"
        placeholder="Type a name or email"
        autocomplete="off"
      />
      <mat-autocomplete
        #suggestions="matAutocomplete"
        [displayWith]="display"
        (optionSelected)="selected.emit($event.option.value?.id ?? null)"
      >
        @if (allowAll()) {
          <mat-option [value]="null">All employees</mat-option>
        }
        @if (busy()) {
          <mat-option disabled>Loading employees…</mat-option>
        } @else {
          @for (person of page()?.results ?? []; track person.id) {
            <mat-option [value]="person"
              >{{ person.name }} <small>{{ person.email }}</small></mat-option
            >
          } @empty {
            <mat-option disabled>{{
              error() ? 'Employees unavailable' : 'No matching employees'
            }}</mat-option>
          }
        }
      </mat-autocomplete>
      <mat-hint>Type to search, then select a suggestion.</mat-hint>
    </mat-form-field>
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
          Previous employees
        </button>
        <button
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
  search = new FormControl<Employee | string | null>('');
  readonly page = signal<Page<Employee> | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  private service = inject(EmployeeService);
  private query = new Subject<{ search: string; cursor: string }>();
  private term = '';
  readonly display = (person: Employee | string | null) =>
    typeof person === 'string' ? person : (person?.name ?? '');

  constructor() {
    this.query
      .pipe(
        startWith({ search: '', cursor: '' }),
        switchMap(({ search, cursor }) => {
          this.busy.set(true);
          this.error.set('');
          return timer(cursor ? 0 : 250).pipe(
            switchMap(() => this.service.list(search, cursor)),
            catchError(() => {
              this.error.set('Employees could not be loaded. Try searching again.');
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((page) => {
        this.page.set(page);
        this.busy.set(false);
      });
    this.search.valueChanges.pipe(takeUntilDestroyed()).subscribe((value) => {
      if (typeof value === 'string' || value === null) {
        this.selected.emit(null);
        this.term = value ?? '';
        this.query.next({ search: this.term, cursor: '' });
      }
    });
    effect((onCleanup) => {
      const id = this.value();
      const current = this.search.value;
      if (!id) {
        if (current && typeof current !== 'string') this.search.setValue('');
        return;
      }
      if (typeof current !== 'string' && current?.id === id) return;
      const sub = this.service.get(id).subscribe({
        next: (person) => this.search.setValue(person, { emitEvent: false }),
        error: () => this.error.set('The assigned employee could not be loaded.'),
      });
      onCleanup(() => sub.unsubscribe());
    });
  }
  move(url: string | null) {
    this.query.next({ search: this.term, cursor: cursorFrom(url) });
  }
}
