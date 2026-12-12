import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { finalize } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { UnsavedChanges } from '../../core/unsaved-changes';
import { errorMessage } from '../../shared/api-error';

@Component({
  selector: 'app-change-password',
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="page-heading">
      <div>
        <h1>{{ auth.user()?.must_change_password ? 'Set your password' : 'Change password' }}</h1>
        <p class="muted">
          {{
            auth.user()?.must_change_password
              ? 'Replace your temporary password to open your workspace.'
              : 'Choose a password you do not use elsewhere.'
          }}
        </p>
      </div>
    </div>
    <form
      class="card editor-card password-editor"
      [formGroup]="form"
      (ngSubmit)="submit()"
      [attr.inert]="busy() ? '' : null"
      [attr.aria-busy]="busy()"
    >
      @if (error()) {
        <p role="alert" class="notice error">{{ error() }}</p>
      }
      <mat-form-field appearance="outline"
        ><mat-label>Current password</mat-label
        ><input
          matInput
          type="password"
          autocomplete="current-password"
          formControlName="current"
          maxlength="128"
        /><mat-error>Enter your current password.</mat-error></mat-form-field
      >
      <mat-form-field appearance="outline"
        ><mat-label>New password</mat-label
        ><input
          matInput
          type="password"
          autocomplete="new-password"
          formControlName="password"
          maxlength="128"
        /><mat-hint
          >Use at least 12 characters. Avoid common passwords and personal details.</mat-hint
        ><mat-error>Use 12–128 characters.</mat-error></mat-form-field
      >
      <mat-form-field appearance="outline"
        ><mat-label>Confirm new password</mat-label
        ><input
          matInput
          type="password"
          autocomplete="new-password"
          formControlName="confirm"
          maxlength="128"
        /><mat-error>Confirm your new password.</mat-error></mat-form-field
      >
      @if (form.hasError('mismatch') && form.controls.confirm.touched) {
        <p class="field-error" role="alert">New passwords do not match.</p>
      }
      <p class="form-note">
        After changing your password, sign in again. Other signed-in sessions will also need the new
        password.
      </p>
      <div class="form-actions">
        <button mat-flat-button type="submit" [disabled]="busy()">
          {{ busy() ? 'Saving…' : 'Save password' }}
        </button>
      </div>
    </form>`,
})
export class ChangePassword {
  readonly auth = inject(AuthService);
  private destroyRef = inject(DestroyRef);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly form = inject(NonNullableFormBuilder).group(
    {
      current: ['', [Validators.required, Validators.maxLength(128)]],
      password: ['', [Validators.required, Validators.minLength(12), Validators.maxLength(128)]],
      confirm: ['', [Validators.required, Validators.maxLength(128)]],
    },
    {
      validators: (form) =>
        form.get('password')?.value === form.get('confirm')?.value ? null : { mismatch: true },
    },
  );
  private markSaved = inject(UnsavedChanges).track(
    () => this.form.getRawValue(),
    () => this.busy(),
  );
  submit() {
    if (this.busy()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    this.busy.set(true);
    this.error.set('');
    const { current, password } = this.form.getRawValue();
    this.auth
      .changePassword(current, password)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: () => {
          this.form.reset();
          this.markSaved();
          this.busy.set(false);
          this.auth.passwordChanged();
        },
        error: (e: unknown) => this.error.set(errorMessage(e, true)),
      });
  }
}
