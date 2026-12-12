import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { AuthService } from './core/auth/auth.service';
import { Navigation } from './core/navigation';
import { UnsavedChanges } from './core/unsaved-changes';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, MatButtonModule],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  readonly auth = inject(AuthService);
  readonly navigation = inject(Navigation);
  readonly unsaved = inject(UnsavedChanges);

  async signOut() {
    if (await this.unsaved.confirmLeave()) this.auth.logout();
  }
}
