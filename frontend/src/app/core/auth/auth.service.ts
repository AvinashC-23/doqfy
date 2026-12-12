import { inject, Injectable, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import {
  catchError,
  finalize,
  firstValueFrom,
  map,
  Observable,
  of,
  shareReplay,
  Subject,
  switchMap,
  throwError,
} from 'rxjs';

export interface Session {
  id: number;
  name: string;
  role: 'manager' | 'employee' | 'unassigned';
  employee_id: number | null;
  today: string;
  must_change_password?: boolean;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  readonly user = signal<Session | null>(null);
  readonly logoutUnconfirmed = signal(false);
  readonly logoutPending = signal(false);
  readonly changed = new Subject<void>();
  private access: string | null = null;
  private generation = 0;
  private refreshing?: Observable<string>;
  get token() {
    return this.access;
  }
  get manager() {
    return this.user()?.role === 'manager';
  }

  private clear() {
    this.generation++;
    this.access = null;
    this.user.set(null);
    this.changed.next();
    this.refreshing = undefined;
  }
  async restore(): Promise<void> {
    await firstValueFrom(
      this.http.get('/api/auth/csrf/').pipe(
        switchMap(() => this.refresh()),
        switchMap(() => this.loadUser()),
        catchError(() => of(null)),
      ),
    );
  }
  login(username: string, password: string) {
    if (this.logoutPending()) return throwError(() => new Error('Sign-out is still finishing.'));
    this.clear();
    const generation = this.generation;
    return this.http.get('/api/auth/csrf/').pipe(
      switchMap(() =>
        this.http.post<{ access: string }>('/api/auth/login/', { username, password }),
      ),
      switchMap((result) => {
        if (generation !== this.generation) return throwError(() => new Error('Session changed.'));
        this.access = result.access;
        this.logoutUnconfirmed.set(false);
        return this.loadUser();
      }),
    );
  }
  private loadUser() {
    const generation = this.generation;
    return this.http.get<Session>('/api/auth/me/').pipe(
      map((user) => {
        if (generation !== this.generation) throw new Error('Session changed.');
        this.user.set(user);
        return user;
      }),
    );
  }
  refresh(): Observable<string> {
    if (!this.refreshing) {
      const generation = this.generation;
      const request = this.http.post<{ access: string }>('/api/auth/refresh/', {}).pipe(
        map((result) => {
          if (generation !== this.generation) throw new Error('Session changed.');
          this.access = result.access;
          return result.access;
        }),
        finalize(() => {
          if (this.refreshing === request) this.refreshing = undefined;
        }),
        shareReplay({ bufferSize: 1, refCount: true }),
      );
      this.refreshing = request;
    }
    return this.refreshing;
  }
  logout() {
    if (this.logoutPending()) return;
    this.logoutPending.set(true);
    this.clear();
    this.logoutUnconfirmed.set(false);
    void this.router.navigateByUrl('/login');
    this.http
      .get('/api/auth/csrf/')
      .pipe(
        switchMap(() => this.http.post('/api/auth/logout/', {})),
        finalize(() => this.logoutPending.set(false)),
      )
      .subscribe({
        error: () => this.logoutUnconfirmed.set(true),
        next: () => this.logoutUnconfirmed.set(false),
      });
  }
  expire() {
    const returnUrl = this.router.url;
    this.clear();
    void this.router.navigate(['/login'], { queryParams: { returnUrl } });
  }
  changePassword(current_password: string, new_password: string) {
    return this.http.post<void>('/api/auth/change-password/', { current_password, new_password });
  }
  passwordChanged() {
    this.clear();
    void this.router.navigate(['/login'], { queryParams: { passwordChanged: '1' } });
  }
}
