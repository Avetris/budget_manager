import { Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormArray, FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';

import { CompanyService } from '@core/services/company.service';
import { BudgetStorageService } from '@core/services/budget-storage.service';
import { NetworkService } from '@core/services/network.service';
import { ImageReleaseService } from '@core/services/image-release.service';
import { Company } from '@core/models/company.model';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';

@Component({
  selector: 'app-company-config',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    TranslocoModule
  ],
  templateUrl: './company-config.component.html',
  styleUrl: './company-config.component.scss'
})
export class CompanyConfigComponent {
  private fb = inject(FormBuilder).nonNullable;
  private snackBar = inject(MatSnackBar);
  readonly companyService = inject(CompanyService);
  readonly router = inject(Router)
  readonly translocoService = inject(TranslocoService)

  readonly isSaving = signal<boolean>(false);
  readonly uploadingLogo = signal<boolean>(false);
  readonly storage = inject(BudgetStorageService);
  readonly network = inject(NetworkService);
  private populatedFor: string | null = null;
  private imageRelease = inject(ImageReleaseService);
  /** Logos uploaded on this page; those not saved in the end are deleted again. */
  private uploadedLogos = new Set<string>();

  form = this.fb.group({
    name: ['', Validators.required],
    icon: [''],
    nif: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    phone: [''],
    web: [''],
    street: [''],
    city: [''],
    conditions: [''],
    garanty: [''],
    header: this.fb.array<FormControl<string>>([])
  });

  // Getter helper para iterar sobre los controles de la lista header en el HTML
  get headerArray(): FormArray<FormControl<string>> {
    return this.form.get('header') as FormArray<FormControl<string>>;
  }

  get headerControls(): FormControl<string>[] {
    return this.headerArray.controls;
  }

  constructor() {
    // The company may still be loading when this page is opened directly.
    effect(() => {
      const company = this.companyService.activeCompany();
      if (company && company.id !== this.populatedFor) {
        untracked(() => this.populate(company));
      } else if (!company && this.companyService.loaded()) {
        untracked(() => this.router.navigateByUrl('/'));
      }
    });
    inject(DestroyRef).onDestroy(() => this.releaseUnsavedLogos());
  }

  private releaseUnsavedLogos(): void {
    const company = this.companyService.activeCompany();
    if (!company || this.uploadedLogos.size === 0) return;
    this.imageRelease.release(company.id, [...this.uploadedLogos].filter(url => url !== company.icon));
    this.uploadedLogos.clear();
  }

  private populate(company: Company): void {
    this.populatedFor = company.id;
    this.form.patchValue(company);
    this.headerArray.clear();
    (company.header ?? []).forEach(line => this.addHeaderLine(line));
    this.form.markAsPristine();
  }

  async onLogoSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const companyId = this.companyService.activeCompany()?.id;
    input.value = '';
    if (!file || !companyId) return;
    this.uploadingLogo.set(true);
    try {
      const [url] = await this.storage.uploadBudgetImages(companyId, 'logo', [file]);
      this.uploadedLogos.add(url);
      this.form.patchValue({ icon: url });
      this.form.markAsDirty();
    } catch (error) {
      console.error(error);
      this.snackBar.open(this.translocoService.translate('errors.upload'), this.translocoService.translate('generic.close'), { duration: 4000 });
    } finally {
      this.uploadingLogo.set(false);
    }
  }

  addHeaderLine(value: string = ''): void {
    this.headerArray.push(this.fb.control(value));
  }

  removeHeaderLine(index: number): void {
    this.headerArray.removeAt(index);
  }

  async onSave() {
    if (this.form.invalid) return;

    this.isSaving.set(true);
    try {
      const updatedConfig = this.form.getRawValue();
      const previousLogo = this.companyService.activeCompany()?.icon;

      await this.companyService.updateActiveCompany(updatedConfig);
      this.form.markAsPristine();

      // The replaced logo (kept if a saved PDF version shows it) and unused uploads.
      const companyId = this.companyService.activeCompany()?.id;
      if (companyId && previousLogo && previousLogo !== updatedConfig.icon) {
        this.imageRelease.release(companyId, [previousLogo]);
      }
      this.releaseUnsavedLogos();

      this.snackBar.open(this.translocoService.translate('company_config.saved'), this.translocoService.translate('generic.close'), { duration: 3000 });
    } catch (error) {
      console.error('Error saving setting:', error);
      this.snackBar.open(this.translocoService.translate('company_config.error'), this.translocoService.translate('generic.close'), { duration: 4000 });
    } finally {
      this.isSaving.set(false);
    }
  }
}