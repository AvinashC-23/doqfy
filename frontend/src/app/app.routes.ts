import { Routes } from '@angular/router';
import { authGuard, managerGuard } from './core/auth/auth.guard';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./features/auth/login').then((m) => m.Login) },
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
    canActivate: [authGuard, managerGuard],
    loadComponent: () => import('./features/tasks/task-form').then((m) => m.TaskForm),
  },
  {
    path: 'tasks/:id/edit',
    canActivate: [authGuard],
    loadComponent: () => import('./features/tasks/task-form').then((m) => m.TaskForm),
  },
  {
    path: 'employees',
    canActivate: [authGuard, managerGuard],
    loadComponent: () => import('./features/employees/employees').then((m) => m.Employees),
  },
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  { path: '**', redirectTo: 'dashboard' },
];
