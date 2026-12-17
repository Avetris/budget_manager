import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, FormGroupDirective, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslocoModule } from '@jsverse/transloco';

import { AdminService } from '@core/services/admin.service';
import { CompanyService } from '@core/services/company.service';
import { NetworkService } from '@core/services/network.service';
import { NotifyService } from '@core/services/notify.service';
import { UserService } from '@core/services/user.service';
import { UserConfig } from '@core/models/user-config.model';
import { confirmDialog } from '@shared/dialog/confirm';
import { CLAIMS_SYNC_WORKFLOW_URL } from '@utils/const';

/** Value of the company select that means "administrator, all companies". */
export const ALL_COMPANIES = '__all__';

@Component({
  selector: 'app-admin',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatTooltipModule,
    TranslocoModule,
  ],
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.scss',
})
export class AdminComponent implements OnInit {
  readonly admin = inject(AdminService);
  readonly companyService = inject(CompanyService);
  readonly userService = inject(UserService);
  readonly network = inject(NetworkService);
  private notify = inject(NotifyService);
  private dialog = inject(MatDialog);
  private router = inject(Router);
  private fb = inject(FormBuilder).nonNullable;

  readonly ALL = ALL_COMPANIES;
  readonly syncUrl = CLAIMS_SYNC_WORKFLOW_URL;
  readonly busy = signal(false);

  readonly companyForm = this.fb.group({
    name: ['', Validators.required],
    nif: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
  });

  readonly inviteForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    company: ['', Validators.required],
  });

  readonly companyNames = computed(() => new Map(this.companyService.companies().map(c => [c.id, c.name])));
  readonly usersPerCompany = computed(() => {
    const counts = new Map<string, number>();
    for (const u of this.admin.users()) if (u.companyId) counts.set(u.companyId, (counts.get(u.companyId) ?? 0) + 1);
    return counts;
  });

  ngOnInit(): void {
    this.reload();
  }

  async reload(): Promise<void> {
    try {
      await this.admin.load();
    } catch (error) {
      this.notify.error('admin.load_error', error);
    }
  }

  companyName(id?: string): string {
    return id ? this.companyNames().get(id) ?? id : '';
  }

  isMe(user: UserConfig): boolean {
    return user.id === this.userService.user()?.id;
  }

  async createCompany(form: FormGroupDirective): Promise<void> {
    if (this.companyForm.invalid) return;
    await this.run(async () => {
      const company = await this.companyService.createCompany(this.companyForm.getRawValue());
      form.resetForm(); // also clears 'submitted', so the empty form shows no errors
      this.notify.info('admin.company_created', { name: company.name });
    });
  }

  openCompany(id: string, settings = false): void {
    this.companyService.selectCompanyById(id);
    this.router.navigateByUrl(settings ? '/settings' : '/');
  }

  async invite(form: FormGroupDirective): Promise<void> {
    if (this.inviteForm.invalid) return;
    const { email, company } = this.inviteForm.getRawValue();
    const normalized = email.trim().toLowerCase();
    if (this.admin.users().some(u => u.email?.toLowerCase() === normalized)) {
      this.notify.error('admin.already_user');
      return;
    }
    await this.run(async () => {
      const isAdmin = company === ALL_COMPANIES;
      await this.admin.invite(normalized, isAdmin ? null : company, isAdmin);
      form.resetForm();
      this.notify.info('admin.invited', { email: normalized });
    });
  }

  async cancelInvitation(email: string): Promise<void> {
    const ok = await confirmDialog(this.dialog, {
      title: 'admin.cancel_invite_title',
      message: 'admin.cancel_invite_message',
      params: { email },
      confirm: 'generic.delete',
      danger: true,
    });
    if (ok) await this.run(() => this.admin.cancelInvitation(email));
  }

  async changeAccess(user: UserConfig, value: string): Promise<void> {
    const isAdmin = value === ALL_COMPANIES;
    await this.run(async () => {
      await this.admin.updateUser(user.id, { isAdmin, companyId: isAdmin ? null : value });
      this.notify.info('admin.user_updated');
    });
  }

  async removeUser(user: UserConfig): Promise<void> {
    const ok = await confirmDialog(this.dialog, {
      title: 'admin.remove_user_title',
      message: 'admin.remove_user_message',
      params: { email: user.email },
      confirm: 'admin.remove',
      danger: true,
    });
    if (ok) await this.run(() => this.admin.removeUser(user.id));
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      this.notify.error('admin.save_error', error);
    } finally {
      this.busy.set(false);
    }
  }
}
