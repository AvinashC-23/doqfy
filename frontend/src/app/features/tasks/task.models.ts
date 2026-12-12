export type Priority = 'Low' | 'Medium' | 'High';
export type Status = 'Pending' | 'In Progress' | 'Completed';
export interface Employee {
  id: number;
  name: string;
  email: string;
  login_username?: string | null;
}
export interface AccountCredentials {
  username: string;
  temporary_password: string;
}
export interface EmployeeSaved extends Employee {
  account?: AccountCredentials;
}
export interface Page<T> {
  next: string | null;
  previous: string | null;
  results: T[];
}
export interface Task {
  id: number;
  title: string;
  description: string;
  assigned_to: number;
  assigned_to_name: string;
  priority: Priority;
  status: Status;
  due_date: string;
  created_at: string;
}
export type TaskInput = Pick<
  Task,
  'title' | 'description' | 'assigned_to' | 'priority' | 'status' | 'due_date'
>;
export interface Summary {
  total: number;
  pending: number;
  in_progress: number;
  completed: number;
}
export const STATUSES: Status[] = ['Pending', 'In Progress', 'Completed'];
export const PRIORITIES: Priority[] = ['Low', 'Medium', 'High'];
