import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TranslocoService } from '@jsverse/transloco';
import { filter } from 'rxjs';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class AppComponent {
  constructor() {
    const swUpdate = inject(SwUpdate);
    const snackBar = inject(MatSnackBar);
    const transloco = inject(TranslocoService);

    if (swUpdate.isEnabled) {
      swUpdate.versionUpdates
        .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
        .subscribe(() => {
          snackBar
            .open(transloco.translate('app.update_ready'), transloco.translate('app.reload'))
            .onAction()
            .subscribe(() => document.location.reload());
        });
    }
  }
}
