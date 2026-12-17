import { Component, inject, OnInit, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { MAT_DIALOG_DATA, MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { TranslocoModule } from '@jsverse/transloco';
import { Budget, BudgetVersion } from '@core/models/budget.model';
import { BudgetVersionService } from '@core/services/budget-version.service';
import { BudgetService } from '@core/services/budget.service';
import { NotifyService } from '@core/services/notify.service';
import { confirmDialog } from '@shared/dialog/confirm';
import { BudgetPdfActions } from '../budget-pdf';

@Component({
  selector: 'app-versions-dialog',
  imports: [
    CurrencyPipe,
    DatePipe,
    MatDialogModule,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    TranslocoModule,
  ],
  templateUrl: './versions-dialog.component.html',
  styleUrl: './versions-dialog.component.scss',
})
export class VersionsDialogComponent implements OnInit {
  private readonly data = inject<Budget>(MAT_DIALOG_DATA);
  private readonly versionService = inject(BudgetVersionService);
  private readonly budgetService = inject(BudgetService);
  private readonly notify = inject(NotifyService);
  private readonly dialog = inject(MatDialog);
  readonly pdf = inject(BudgetPdfActions);

  readonly versions = signal<BudgetVersion[]>([]);
  readonly loading = signal<boolean>(true);

  get budget(): Budget {
    return this.budgetService.getById(this.data.id) ?? this.data;
  }

  async ngOnInit(): Promise<void> {
    await this.reload();
  }

  private async reload(): Promise<void> {
    this.loading.set(true);
    try {
      this.versions.set(await this.versionService.list(this.budget));
    } catch (error) {
      this.notify.error('errors.load', error);
    } finally {
      this.loading.set(false);
    }
  }

  async saveNew(): Promise<void> {
    await this.pdf.saveVersion(this.budget);
    await this.reload();
  }

  async remove(version: BudgetVersion): Promise<void> {
    const ok = await confirmDialog(this.dialog, {
      title: 'versions.delete_title',
      message: 'versions.delete_message',
      params: { version: version.version },
      confirm: 'generic.delete',
      danger: true,
    });
    if (!ok) return;
    this.versionService.delete(this.budget, version);
    await this.reload();
  }
}
