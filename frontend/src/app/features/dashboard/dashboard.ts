import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { forkJoin } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { TaskService } from '../tasks/task.service';
import { Summary, Task } from '../tasks/task.models';
import { errorMessage } from '../../shared/api-error';

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, MatButtonModule, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.html',
})
export class Dashboard {
  readonly auth = inject(AuthService);
  private api = inject(TaskService);
  readonly summary = signal<Summary | null>(null);
  readonly tasks = signal<Task[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly cards = [
    {
      key: 'total' as const,
      label: 'Total tasks',
      state: '',
      style: 'all',
      note: 'Everything in your workspace',
    },
    {
      key: 'pending' as const,
      label: 'Pending',
      state: 'Pending',
      style: 'pending',
      note: 'Ready for the next step',
    },
    {
      key: 'in_progress' as const,
      label: 'In progress',
      state: 'In Progress',
      style: 'progress',
      note: 'Moving things forward',
    },
    {
      key: 'completed' as const,
      label: 'Completed',
      state: 'Completed',
      style: 'complete',
      note: 'Good work, delivered',
    },
  ];
  constructor() {
    this.load();
  }
  load() {
    this.loading.set(true);
    this.error.set('');
    forkJoin({ summary: this.api.summary(), tasks: this.api.list({ page_size: '5' }) }).subscribe({
      next: ({ summary, tasks }) => {
        this.summary.set(summary);
        this.tasks.set(tasks.results);
        this.loading.set(false);
      },
      error: (e: unknown) => {
        this.error.set(errorMessage(e));
        this.loading.set(false);
      },
    });
  }
}
