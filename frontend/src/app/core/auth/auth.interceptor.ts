import { inject } from '@angular/core';
import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, of, switchMap, takeUntil, throwError } from 'rxjs';
import { AuthService } from './auth.service';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const url = new URL(request.url, location.origin);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return next(request);
  const token = auth.token;
  const withToken = token
    ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : request;
  if (url.pathname.startsWith('/api/auth/') && url.pathname !== '/api/auth/change-password/')
    return next(withToken);
  return next(withToken).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401)
        return throwError(() => error);
      const refresh = auth.token && auth.token !== token ? of(auth.token) : auth.refresh();
      return refresh.pipe(
        catchError((failure: unknown) => {
          auth.expire();
          return throwError(() => failure);
        }),
        switchMap((access) =>
          next(request.clone({ setHeaders: { Authorization: `Bearer ${access}` } })).pipe(
            catchError((failure: unknown) => {
              if (failure instanceof HttpErrorResponse && failure.status === 401) auth.expire();
              return throwError(() => failure);
            }),
          ),
        ),
      );
    }),
    takeUntil(auth.changed),
  );
};
