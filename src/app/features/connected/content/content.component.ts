import { Component, computed, inject, signal } from '@angular/core';
import { cloudinaryResized } from '@utils/budget-math';
import { DatePipe } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslocoModule } from '@jsverse/transloco';
import { MatTabsModule } from '@angular/material/tabs';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterModule } from '@angular/router';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { BudgetsComponent } from '../budgets/budgets.component';
import { ClientsComponent } from '../clients/clients.component';
import { TasksComponent } from '../tasks/tasks.component';
import { UserService } from '@core/services/user.service';
import { CompanyService } from '@core/services/company.service';
import { AuthService } from '@core/services/auth.service';
import { NetworkService } from '@core/services/network.service';
import { BudgetService } from '@core/services/budget.service';
import { TaskService } from '@core/services/task.service';
import { ClientService } from '@core/services/client.service';

@Component({
  selector: 'app-content-component',
  imports: [
    DatePipe,
    MatFormFieldModule,
    MatSelectModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    MatProgressSpinnerModule,
    MatTabsModule,
    TranslocoModule,
    BudgetsComponent,
    ClientsComponent,
    TasksComponent,
    RouterModule,
  ],
  templateUrl: './content.component.html',
  styleUrl: './content.component.scss',
})
export class ContentComponent {
  readonly authService = inject(AuthService);
  readonly userService = inject(UserService);
  readonly companyService = inject(CompanyService);
  readonly network = inject(NetworkService);
  readonly budgetService = inject(BudgetService);
  private taskService = inject(TaskService);
  private clientService = inject(ClientService);

  /** A logo that failed to load (offline and not cached yet, or deleted): show the icon instead. */
  readonly brokenLogo = signal<string | null>(null);

  /** Small copy of the active company's logo (96 px covers 48 px badges on 2x screens). */
  readonly logoUrl = computed(() => {
    const icon = this.companyService.activeCompany()?.icon;
    const url = icon ? cloudinaryResized(icon, 96) : null;
    return url && url !== this.brokenLogo() ? url : null;
  });

  readonly loadingWorkspace = computed(
    () =>
      this.userService.state() === 'loading' ||
      (this.userService.state() === 'ready' && !this.companyService.loaded())
  );

  readonly noAccess = computed(
    () =>
      this.userService.state() === 'no-access' ||
      (this.companyService.loaded() && !this.companyService.activeCompany())
  );

  /** Budgets: incremental sync (usually 1 read). Catalogs: 1 read each. */
  async syncAll(): Promise<void> {
    await Promise.all([this.budgetService.sync(), this.taskService.refresh(), this.clientService.refresh()]);
  }

  logout(): Promise<void> {
    return this.authService.logout();
  }
}
