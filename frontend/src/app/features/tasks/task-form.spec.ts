import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, ActivatedRoute } from '@angular/router';
import { TaskForm } from './task-form';
import { AuthService } from '../../core/auth/auth.service';

describe('Task editor', () => {
  let requests: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TaskForm],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null } } } },
      ],
    });
    TestBed.inject(AuthService).user.set({
      id: 1,
      name: 'Manager',
      role: 'manager',
      employee_id: null,
      today: '2026-12-12',
    });
    requests = TestBed.inject(HttpTestingController);
  });
  afterEach(() => requests.verify());
  it('requires title, assignee and a valid due date; preserves an unchanged overdue date', () => {
    const component = TestBed.createComponent(TaskForm).componentInstance;
    component.submit();
    requests.expectNone('/api/tasks/');
    component.form.patchValue({
      title: ' ',
      assigned_to: 1,
      due_date: new Date('2026-12-11T00:00:00'),
    });
    expect(component.form.invalid).toBe(true);
    component.originalDate = '2026-12-11';
    component.form.patchValue({ title: 'Valid title', due_date: new Date('2026-12-11T00:00:00') });
    expect(component.form.valid).toBe(true);
    component.form.controls.due_date.setValue(new Date('2026-12-10T00:00:00'));
    expect(component.form.controls.due_date.hasError('past')).toBe(true);
  });
  it('retains input and exposes a field error after a rejected save', () => {
    const component = TestBed.createComponent(TaskForm).componentInstance;
    component.form.patchValue({
      title: 'Retain my input',
      assigned_to: 1,
      due_date: new Date('2026-12-12T00:00:00'),
    });
    component.submit();
    requests
      .expectOne('/api/tasks/')
      .flush(
        { assigned_to: ['Employee no longer exists.'] },
        { status: 400, statusText: 'Bad Request' },
      );
    expect(component.form.controls.title.value).toBe('Retain my input');
    expect(component.fieldErrors()['assigned_to']).toContain('no longer exists');
    expect(component.busy()).toBe(false);
  });
  it('blocks duplicate submission while a save is pending', () => {
    const component = TestBed.createComponent(TaskForm).componentInstance;
    component.form.patchValue({
      title: 'One request',
      assigned_to: 1,
      due_date: new Date('2026-12-12T00:00:00'),
    });
    component.submit();
    component.submit();
    requests.expectOne('/api/tasks/').error(new ProgressEvent('error'));
    expect(component.uncertain()).toBe(true);
    expect(component.form.controls.title.value).toBe('One request');
  });
});
