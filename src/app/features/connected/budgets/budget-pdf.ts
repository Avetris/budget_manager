import { inject, Injectable } from '@angular/core';
import { Budget, BudgetVersion } from '@core/models/budget.model';
import { CompanyService } from '@core/services/company.service';
import { GeneratorService, PdfOutput } from '@core/services/generator.service';
import { BudgetVersionService } from '@core/services/budget-version.service';
import { NotifyService } from '@core/services/notify.service';

/** UI-side PDF actions shared by the budget list and the versions dialog. */
@Injectable({ providedIn: 'root' })
export class BudgetPdfActions {
  private generator = inject(GeneratorService);
  private companyService = inject(CompanyService);
  private versions = inject(BudgetVersionService);
  private notify = inject(NotifyService);

  /** Preview from the current data. Nothing is stored. */
  preview(budget: Budget): Promise<void> {
    const target = this.generator.openPreviewWindow();
    return this.run(() =>
      this.generator.generate({ budget, company: this.company() }, { kind: 'open', target })
    );
  }

  /** Stores a snapshot (version) and opens the PDF rendered from that snapshot. */
  saveVersion(budget: Budget): Promise<void> {
    const target = this.generator.openPreviewWindow();
    const version = this.versions.save(budget, this.company());
    this.notify.info('versions.saved', { version: version.version });
    return this.run(() =>
      this.generator.generate(
        { budget: version.budget, company: version.company },
        { kind: 'open', target },
        this.fileName(version)
      )
    );
  }

  openVersion(version: BudgetVersion, mode: 'open' | 'download'): Promise<void> {
    const output: PdfOutput =
      mode === 'open' ? { kind: 'open', target: this.generator.openPreviewWindow() } : { kind: 'download' };
    return this.run(() =>
      this.generator.generate({ budget: version.budget, company: version.company }, output, this.fileName(version))
    );
  }

  private fileName(version: BudgetVersion): string {
    return `${version.budget.number}_v${version.version}`;
  }

  private company() {
    const company = this.companyService.activeCompany();
    if (!company) throw new Error('No active company');
    return company;
  }

  private async run(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (error) {
      this.notify.error('errors.pdf', error);
    }
  }
}
