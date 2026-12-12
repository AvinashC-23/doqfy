import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { authInterceptor } from './auth.interceptor';

const session = { id: 1, name: 'Alice', role: 'employee', employee_id: 1, today: '2026-12-12' };
describe('Session lifecycle', () => {
  let auth: AuthService;
  let http: HttpClient;
  let requests: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: Router,
          useValue: {
            url: '/tasks',
            navigate: () => Promise.resolve(true),
            navigateByUrl: () => Promise.resolve(true),
          },
        },
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpClient);
    requests = TestBed.inject(HttpTestingController);
  });
  afterEach(() => requests.verify());
  function login() {
    auth.login('alice', 'password').subscribe();
    requests.expectOne('/api/auth/csrf/').flush(null);
    requests.expectOne('/api/auth/login/').flush({ access: 'old-token' });
    requests.expectOne('/api/auth/me/').flush(session);
  }
  it('shares one refresh for simultaneous unauthorized reads', () => {
    login();
    const results: unknown[] = [];
    http.get('/api/tasks/').subscribe((value) => results.push(value));
    http.get('/api/employees/').subscribe((value) => results.push(value));
    requests.expectOne('/api/tasks/').flush({}, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/api/employees/').flush({}, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/api/auth/refresh/').flush({ access: 'new-token' });
    for (const url of ['/api/tasks/', '/api/employees/']) {
      const request = requests.expectOne(url);
      expect(request.request.headers.get('Authorization')).toBe('Bearer new-token');
      request.flush([]);
    }
    expect(results).toHaveLength(2);
  });
  it('does not expire the session when a retried request returns a validation error', () => {
    login();
    let status = 0;
    http.put('/api/tasks/1/', {}).subscribe({ error: (error) => (status = error.status) });
    requests.expectOne('/api/tasks/1/').flush({}, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('/api/auth/refresh/').flush({ access: 'new-token' });
    requests
      .expectOne('/api/tasks/1/')
      .flush({ title: ['Required'] }, { status: 400, statusText: 'Bad Request' });
    expect(status).toBe(400);
    expect(auth.user()?.id).toBe(1);
  });
  it('does not restore a user from a late refresh after logout', () => {
    login();
    let failed = false;
    auth.refresh().subscribe({ error: () => (failed = true) });
    const late = requests.expectOne('/api/auth/refresh/');
    auth.logout();
    requests.expectOne('/api/auth/csrf/').flush(null);
    requests.expectOne('/api/auth/logout/').flush(null);
    late.flush({ access: 'late-token' });
    expect(failed).toBe(true);
    expect(auth.token).toBeNull();
    expect(auth.user()).toBeNull();
  });
  it('cancels old user reads when switching accounts', () => {
    login();
    http.get('/api/tasks/').subscribe();
    const pending = requests.expectOne('/api/tasks/');
    login();
    expect(pending.cancelled).toBe(true);
  });
  it('does not attach credentials to an external origin', () => {
    login();
    http.get('https://example.test/api/tasks/').subscribe();
    const request = requests.expectOne('https://example.test/api/tasks/');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush([]);
  });
  it('clears local state immediately and reports unconfirmed server logout', () => {
    login();
    auth.logout();
    expect(auth.user()).toBeNull();
    expect(auth.token).toBeNull();
    requests.expectOne('/api/auth/csrf/').flush(null);
    requests.expectOne('/api/auth/logout/').error(new ProgressEvent('error'));
    expect(auth.logoutUnconfirmed()).toBe(true);
  });
  it('never automatically retries an uncertain write', () => {
    login();
    let errors = 0;
    http.post('/api/tasks/', {}).subscribe({ error: () => errors++ });
    requests.expectOne('/api/tasks/').error(new ProgressEvent('error'));
    requests.expectNone('/api/auth/refresh/');
    expect(errors).toBe(1);
  });
  it('does not start a new login until cookie logout finishes', () => {
    login();
    auth.logout();
    requests.expectOne('/api/auth/csrf/').flush(null);
    const logout = requests.expectOne('/api/auth/logout/');
    let rejected = false;
    auth.login('bob', 'password').subscribe({ error: () => (rejected = true) });
    expect(rejected).toBe(true);
    requests.expectNone('/api/auth/login/');
    logout.flush(null);
    expect(auth.logoutPending()).toBe(false);
  });
});
