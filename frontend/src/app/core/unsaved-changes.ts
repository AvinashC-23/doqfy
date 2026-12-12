import { DestroyRef, Injectable, Injector, inject, signal } from '@angular/core';
import type { MatDialogRef } from '@angular/material/dialog';
import { CanDeactivateFn } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth/auth.service';
import type { ConfirmDialog } from '../shared/confirm-dialog';

interface Draft {
  changed: () => boolean;
  pending: () => boolean;
}

@Injectable({ providedIn: 'root' })
export class UnsavedChanges {
  private injector = inject(Injector);
  private auth = inject(AuthService);
  private draft = signal<Draft | null>(null);
  private confirmation?: Promise<boolean>;
  private confirmationDialog?: MatDialogRef<ConfirmDialog>;

  constructor() {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (this.auth.user() && (this.pending() || this.draft()?.changed())) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('beforeunload', beforeUnload));
  }

  track(read: () => unknown, pending: () => boolean): () => void {
    let baseline = JSON.stringify(read());
    const draft = { changed: () => JSON.stringify(read()) !== baseline, pending };
    this.draft.set(draft);
    inject(DestroyRef).onDestroy(() => {
      if (this.draft() === draft) this.draft.set(null);
    });
    return () => {
      baseline = JSON.stringify(read());
    };
  }

  pending(): boolean {
    return this.draft()?.pending() ?? false;
  }

  async confirmLeave(): Promise<boolean> {
    if (!this.auth.user() || (!this.pending() && !this.draft()?.changed())) {
      this.confirmationDialog?.close(false);
      return true;
    }
    if (this.confirmation) return this.confirmation;
    this.confirmation = this.askToLeave().finally(() => {
      this.confirmation = undefined;
      this.confirmationDialog = undefined;
    });
    return this.confirmation;
  }

  private async askToLeave(): Promise<boolean> {
    const [{ MatDialog }, { ConfirmDialog }] = await Promise.all([
      import('@angular/material/dialog'),
      import('../shared/confirm-dialog'),
    ]);
    // A save or sign-out can finish while the dialog code is loading.
    if (!this.auth.user() || (!this.pending() && !this.draft()?.changed())) return true;
    const pending = this.pending();
    this.confirmationDialog = this.injector.get(MatDialog).open(ConfirmDialog, {
      width: '440px',
      data: {
        title: pending ? 'Save in progress' : 'Leave without saving?',
        message: pending
          ? 'Please wait for the current operation to finish before leaving this screen.'
          : 'Your unsaved changes will be lost. Anything already saved will stay saved.',
        cancelLabel: pending ? 'Keep waiting' : 'Stay and keep editing',
        confirmLabel: pending ? null : 'Leave without saving',
      },
    });
    return (await firstValueFrom(this.confirmationDialog.afterClosed())) === true;
  }
}

export const unsavedChangesGuard: CanDeactivateFn<unknown> = () =>
  inject(UnsavedChanges).confirmLeave();
