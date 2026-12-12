import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Page, Summary, Task, TaskInput } from './task.models';

@Injectable({ providedIn: 'root' })
export class TaskService {
  private http = inject(HttpClient);
  list(params: Record<string, string> = {}) {
    return this.http.get<Page<Task>>('/api/tasks/', { params });
  }
  get(id: number) {
    return this.http.get<Task>(`/api/tasks/${id}/`);
  }
  create(input: TaskInput) {
    return this.http.post<Task>('/api/tasks/', input);
  }
  update(id: number, input: Partial<TaskInput>) {
    return this.http.patch<Task>(`/api/tasks/${id}/`, input);
  }
  delete(id: number) {
    return this.http.delete<void>(`/api/tasks/${id}/`);
  }
  summary() {
    return this.http.get<Summary>('/api/tasks/summary/');
  }
}
