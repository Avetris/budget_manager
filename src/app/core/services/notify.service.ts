import { inject, Injectable } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslocoService } from '@jsverse/transloco';

@Injectable({ providedIn: 'root' })
export class NotifyService {
  private snackBar = inject(MatSnackBar);
  private transloco = inject(TranslocoService);

  info(key: string, params?: Record<string, unknown>): void {
    this.snackBar.open(this.transloco.translate(key, params), this.transloco.translate('generic.close'), {
      duration: 3000,
    });
  }

  error(key: string, error?: unknown): void {
    if (error) console.error(error);
    this.snackBar.open(this.transloco.translate(key), this.transloco.translate('generic.close'), {
      duration: 6000,
      panelClass: 'snackbar-error',
    });
  }
}
