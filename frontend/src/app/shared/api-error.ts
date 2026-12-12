import { HttpErrorResponse } from '@angular/common/http';

export function errorMessage(error: unknown, mutation = false): string {
  if (!(error instanceof HttpErrorResponse)) return 'Something went wrong. Please try again.';
  if (error.status === 0 || error.status >= 500)
    return mutation
      ? 'We could not confirm this change. Check saved records before trying again.'
      : 'The service is unavailable. Check your connection and try again.';
  if (error.status === 404) return 'This record is no longer available or you do not have access.';
  if (error.status === 403) return 'You do not have permission for this action.';
  const body: unknown = error.error;
  if (body && typeof body === 'object') {
    return Object.entries(body)
      .map(
        ([key, value]) =>
          `${key === 'detail' || key === 'non_field_errors' ? '' : key.replaceAll('_', ' ') + ': '}${Array.isArray(value) ? value.join(' ') : String(value)}`,
      )
      .join(' ');
  }
  return 'The request could not be completed.';
}
