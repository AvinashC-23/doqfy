import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Employees } from './employees';
import { EmployeeService } from './employee.service';
import { of } from 'rxjs';

describe('Employee editor', () => {
  it('provisions an existing profile once and keeps an unrelated editor draft', async () => {
    TestBed.configureTestingModule({
      imports: [Employees],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const person = {
      id: 42,
      name: 'Existing employee',
      email: 'existing@example.test',
      login_username: null,
    };
    vi.spyOn(TestBed.inject(EmployeeService), 'list').mockReturnValue(
      of({ results: [person], next: null, previous: null }),
    );
    const fixture = TestBed.createComponent(Employees);
    fixture.detectChanges();
    await fixture.whenStable();
    const element: HTMLElement = fixture.nativeElement;
    const requests = TestBed.inject(HttpTestingController);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(
        element.querySelector('[aria-label="Create login for Existing employee"]'),
      ).not.toBeNull();
    });
    fixture.componentInstance.form.setValue({ name: 'Unsaved draft', email: 'draft@example.test' });
    element
      .querySelector<HTMLButtonElement>('[aria-label="Create login for Existing employee"]')!
      .click();
    fixture.componentInstance.createAccount(person);
    const pending = requests.expectOne('/api/employees/42/account/');
    expect(pending.request.method).toBe('POST');
    pending.flush({ username: 'employee-42', temporary_password: 'generated-test-password' });
    fixture.detectChanges();
    expect(element.textContent).toContain('Employee login created');
    expect(element.querySelector('[data-testid="temporary-password"]')?.textContent).toContain(
      'generated-test-password',
    );
    expect(fixture.componentInstance.form.controls.name.value).toBe('Unsaved draft');
    const hide = Array.from(element.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Hide login details'),
    )!;
    hide.click();
    fixture.detectChanges();
    expect(element.querySelector('[data-testid="temporary-password"]')).toBeNull();
    requests.verify();
    fixture.destroy();
  });
  it('clears submitted validation after saving, but validates the next attempt', async () => {
    TestBed.configureTestingModule({
      imports: [Employees],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    vi.spyOn(TestBed.inject(EmployeeService), 'list').mockReturnValue(
      of({ results: [], next: null, previous: null }),
    );
    const fixture = TestBed.createComponent(Employees);
    const requests = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    fixture.componentInstance.form.setValue({ name: 'New employee', email: 'new@example.test' });
    element
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    requests
      .expectOne('/api/employees/')
      .flush({ id: 42, name: 'New employee', email: 'new@example.test' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(element.textContent).toContain('Employee saved.');
    expect(element.querySelectorAll('mat-error')).toHaveLength(0);
    expect(fixture.componentInstance.form.getRawValue()).toEqual({ name: '', email: '' });

    element
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(element.querySelectorAll('mat-error')).toHaveLength(2);
    expect(element.textContent).not.toContain('Employee saved.');
    requests.expectNone((request) => request.method === 'POST');
    fixture.destroy();
    requests.verify();
  });
});
