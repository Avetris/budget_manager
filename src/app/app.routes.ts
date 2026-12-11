import { Routes } from '@angular/router';
import { authGuard, loginGuard } from '@core/services/auth.service';

export const routes: Routes = [
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./features/connected/content/content.component').then(m => m.ContentComponent),
  },
  {
    path: 'login',
    canActivate: [loginGuard],
    loadComponent: () => import('./features/login/login.component').then(m => m.LoginComponent),
  },
  {
    path: 'settings',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/connected/company-config/company-config.component').then(m => m.CompanyConfigComponent),
  },
  { path: '**', redirectTo: '' },
];
