import { Component, inject, signal, computed } from '@angular/core';
import { CurrencyPipe, DatePipe, NgClass } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTableModule } from '@angular/material/table';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatDialog } from '@angular/material/dialog';
import { TranslocoModule } from '@jsverse/transloco';

import { BudgetService } from '@core/services/budget.service';
import { Budget, BUDGET_STATUSES, BudgetStatus } from '@core/models/budget.model';
import { confirmDialog } from '@shared/dialog/confirm';
import { BudgetDialogComponent, BudgetDialogData } from './budget-dialog/budget-dialog.component';
import { VersionsDialogComponent } from './versions-dialog/versions-dialog.component';
import { BudgetPdfActions } from './budget-pdf';

@Component({
  selector: 'app-budgets-component',
  standalone: true,
  imports: [
    NgClass,
    CurrencyPipe,
    DatePipe,
    MatButtonModule,
    MatIconModule,
    MatTableModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatMenuModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    TranslocoModule,
  ],
  templateUrl: './budgets.component.html',
  styleUrl: './budgets.component.scss',
})
export class BudgetsComponent {
  readonly dialog = inject(MatDialog);
  readonly budgetService = inject(BudgetService);
  readonly pdf = inject(BudgetPdfActions);

  readonly statuses = BUDGET_STATUSES;
  displayedColumns: string[] = ['number', 'client', 'date', 'status', 'total', 'actions'];
  expandedId = signal<string | null>(null);

  searchTerm = signal<string>('');
  statusFilter = signal<BudgetStatus | ''>('');

  filteredBudgets = computed(() => {
    const term = this.searchTerm().toLowerCase().trim();
    const status = this.statusFilter();
    return this.budgetService.sortedBudgets().filter(b => {
      if (status && b.status !== status) return false;
      if (!term) return true;
      return (
        b.number.toLowerCase().includes(term) ||
        b.client.name.toLowerCase().includes(term) ||
        (b.client.nif ?? '').toLowerCase().includes(term)
      );
    });
  });

  /** Totals per status for the summary cards. */
  summary = computed(() => {
    const result = { draft: 0, sent: 0, accepted: 0, rejected: 0 } as Record<BudgetStatus, number>;
    for (const b of this.budgetService.budgets()) result[b.status] = (result[b.status] ?? 0) + b.total;
    return result;
  });

  onSearchChange(event: Event): void {
    this.searchTerm.set((event.target as HTMLInputElement).value);
  }

  toggleExpand(budget: Budget): void {
    this.expandedId.update(id => (id === budget.id ? null : budget.id));
  }

  private openDialog(data: BudgetDialogData | null): void {
    this.dialog.open(BudgetDialogComponent, {
      width: '900px',
      maxWidth: '95vw',
      maxHeight: '95vh',
      data,
      disableClose: true,
      autoFocus: false,
    });
  }

  openCreateBudgetModal(): void {
    this.openDialog(null);
  }

  openEditBudgetModal(budget: Budget): void {
    this.openDialog({ budget });
  }

  duplicate(budget: Budget): void {
    this.openDialog({ budget, duplicate: true });
  }

  openVersions(budget: Budget): void {
    this.dialog.open(VersionsDialogComponent, { width: '560px', maxWidth: '95vw', data: budget, autoFocus: false });
  }

  setStatus(budget: Budget, status: BudgetStatus): void {
    if (budget.status !== status) this.budgetService.updateStatus(budget, status);
  }

  async delete(budget: Budget): Promise<void> {
    const ok = await confirmDialog(this.dialog, {
      title: 'budgets.delete_title',
      message: 'budgets.delete_message',
      params: { number: budget.number },
      confirm: 'generic.delete',
      danger: true,
    });
    if (ok) this.budgetService.delete(budget);
  }

  getStatusClass(status: BudgetStatus): string {
    return `status-${status}`;
  }
}
