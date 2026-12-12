import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = (_, state) => {
  const user = inject(AuthService).user();
  const router = inject(Router);
  if (!user) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  return user.must_change_password && !state.url.startsWith('/change-password')
    ? router.createUrlTree(['/change-password'])
    : true;
};
export const managerGuard: CanActivateFn = () =>
  inject(AuthService).manager ? true : inject(Router).createUrlTree(['/tasks']);
