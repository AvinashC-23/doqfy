import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AccountCredentials, Employee, EmployeeSaved, Page } from '../tasks/task.models';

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
      ? this.http.patch<EmployeeSaved>(`/api/employees/${id}/`, input)
      : this.http.post<EmployeeSaved>('/api/employees/', input);
  }
  createAccount(id: number) {
    return this.http.post<AccountCredentials>(`/api/employees/${id}/account/`, {});
  }
  delete(id: number) {
    return this.http.delete<void>(`/api/employees/${id}/`);
  }
}
export function cursorFrom(url: string | null): string {
  return url ? (new URL(url, location.origin).searchParams.get('cursor') ?? '') : '';
}
