import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { finalize } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { errorMessage } from '../../shared/api-error';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="login-layout">
    <section class="login-story">
      <a class="brand" href="/">d<span>o</span>qfy<span class="brand-dot">.</span></a>
      <div>
        <span class="eyebrow">A CLEARER WAY TO WORK</span>
        <h1>Good work.<br />All in one place.</h1>
        <p>Keep your team aligned, your priorities clear,<br />and your next step in sight.</p>
        <div class="story-line"></div>
        <span class="story-caption">PEOPLE · PRIORITIES · PROGRESS</span>
      </div>
      <small>Your team's everyday workspace.</small>
    </section>
    <section class="login-panel">
      <div class="login-form">
        <span class="eyebrow">WELCOME BACK</span>
        <h2>Sign in to your workspace</h2>
        <p class="muted">Pick up where your team left off.</p>
        @if (passwordChanged) {
          <p class="notice success" role="status">
            Password changed. Sign in with your new password.
          </p>
        }
        @if (auth.logoutUnconfirmed()) {
          <div class="notice error" role="alert">
            Local data cleared. Server sign-out could not be confirmed. Reloading may restore your
            session.<button mat-button (click)="auth.logout()">Retry sign-out</button>
          </div>
        }
        @if (error()) {
          <div class="notice error" role="alert">{{ error() }}</div>
        }
        <form [formGroup]="form" (ngSubmit)="submit()">
          <mat-form-field appearance="outline"
            ><mat-label>Username</mat-label
            ><input matInput formControlName="username" autocomplete="username" />
            @if (form.controls.username.invalid) {
              <mat-error>Username is required</mat-error>
            }
          </mat-form-field>
          <mat-form-field appearance="outline"
            ><mat-label>Password</mat-label
            ><input
              matInput
              type="password"
              formControlName="password"
              autocomplete="current-password"
            />
            @if (form.controls.password.invalid) {
              <mat-error>Password is required</mat-error>
            }
          </mat-form-field>
          <button
            mat-flat-button
            class="wide"
            type="submit"
            [disabled]="busy() || auth.logoutPending()"
          >
            {{ busy() ? 'Signing in…' : 'Sign in' }} <span aria-hidden="true">↗</span>
          </button>
        </form>
        <p class="login-help">Need access? Ask your workspace administrator.</p>
      </div>
    </section>
  </div>`,
})
export class Login {
  readonly auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  readonly passwordChanged = this.route.snapshot.queryParamMap.has('passwordChanged');
  readonly form = inject(NonNullableFormBuilder).group({
    username: ['', Validators.required],
    password: ['', Validators.required],
  });
  readonly error = signal('');
  readonly busy = signal(false);
  submit() {
    if (this.busy()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    this.error.set('');
    const { username, password } = this.form.getRawValue();
    this.auth
      .login(username, password)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => {
          const target = this.route.snapshot.queryParamMap.get('returnUrl');
          void this.router.navigateByUrl(
            target &&
              target.startsWith('/') &&
              !target.startsWith('//') &&
              !target.includes('\\') &&
              !target.startsWith('/login')
              ? target
              : '/dashboard',
          );
        },
        error: (e: unknown) => this.error.set(errorMessage(e)),
      });
  }
}
