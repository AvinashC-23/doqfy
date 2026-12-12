import { Routes } from '@angular/router';
import { authGuard, managerGuard } from './core/auth/auth.guard';
import { unsavedChangesGuard } from './core/unsaved-changes';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./features/auth/login').then((m) => m.Login) },
  {
    path: 'change-password',
    canActivate: [authGuard],
    canDeactivate: [unsavedChangesGuard],
    loadComponent: () => import('./features/auth/change-password').then((m) => m.ChangePassword),
  },
  {
    path: 'dashboard',
    canActivate: [authGuard],
    loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard),
  },
  {
    path: 'tasks',
    canActivate: [authGuard],
    loadComponent: () => import('./features/tasks/task-list').then((m) => m.TaskList),
  },
  {
    path: 'tasks/new',
    canDeactivate: [unsavedChangesGuard],
    canActivate: [authGuard, managerGuard],
    loadComponent: () => import('./features/tasks/task-form').then((m) => m.TaskForm),
  },
  {
    path: 'tasks/:id/edit',
    canDeactivate: [unsavedChangesGuard],
    canActivate: [authGuard],
    loadComponent: () => import('./features/tasks/task-form').then((m) => m.TaskForm),
  },
  {
    path: 'employees',
    canDeactivate: [unsavedChangesGuard],
    canActivate: [authGuard, managerGuard],
    loadComponent: () => import('./features/employees/employees').then((m) => m.Employees),
  },
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  { path: '**', redirectTo: 'dashboard' },
];
