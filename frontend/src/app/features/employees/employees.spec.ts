import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Employees } from './employees';
import { EmployeeService } from './employee.service';
import { of } from 'rxjs';

describe('Employee editor', () => {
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
