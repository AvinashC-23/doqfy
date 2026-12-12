import { Location } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';

@Injectable({ providedIn: 'root' })
export class Navigation {
  private router = inject(Router);
  private location = inject(Location);
  private depth = signal(0);
  readonly url = signal('');
  private initialized = false;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (!(event instanceof NavigationEnd)) return;
      const navigation = this.router.currentNavigation();
      const state = this.location.getState() as { doqfyDepth?: number };
      let depth = this.depth();
      if (!this.initialized || navigation?.trigger === 'popstate') {
        depth = state.doqfyDepth ?? 0;
      } else if (!navigation?.extras.replaceUrl && !navigation?.extras.skipLocationChange) {
        depth++;
      }
      if (event.urlAfterRedirects.startsWith('/login') || this.url().startsWith('/login'))
        depth = 0;
      this.depth.set(depth);
      this.url.set(event.urlAfterRedirects);
      this.initialized = true;
      this.location.replaceState(this.location.path(), '', { ...state, doqfyDepth: depth });
    });
  }

  canGoBack(): boolean {
    return !this.url().startsWith('/login') && (this.depth() > 0 || this.url() !== '/dashboard');
  }

  back() {
    if (!this.canGoBack()) return;
    if (this.depth() > 0) this.location.back();
    else
      void this.router.navigateByUrl(this.url().startsWith('/tasks/') ? '/tasks' : '/dashboard', {
        replaceUrl: true,
      });
  }
}
