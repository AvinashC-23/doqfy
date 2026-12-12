import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Employee, Page } from '../tasks/task.models';

@Injectable({ providedIn: 'root' })
export class EmployeeService {
  private http = inject(HttpClient);
  list(search = '', cursor = '') {
    return this.http.get<Page<Employee>>('/api/employees/', {
      params: { search, ...(cursor ? { cursor } : {}) },
    });
  }
  get(id: number) {
    return this.http.get<Employee>(`/api/employees/${id}/`);
  }
  save(input: Pick<Employee, 'name' | 'email'>, id?: number) {
    return id
      ? this.http.patch<Employee>(`/api/employees/${id}/`, input)
      : this.http.post<Employee>('/api/employees/', input);
  }
  delete(id: number) {
    return this.http.delete<void>(`/api/employees/${id}/`);
  }
}
export function cursorFrom(url: string | null): string {
  return url ? (new URL(url, location.origin).searchParams.get('cursor') ?? '') : '';
}
