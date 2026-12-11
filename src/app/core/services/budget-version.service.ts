import { inject, Injectable } from '@angular/core';
import {
  collection,
  doc,
  Firestore,
  getDocs,
  getDocsFromCache,
  increment,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from '@angular/fire/firestore';
import { TranslocoService } from '@jsverse/transloco';
import { Budget, BudgetVersion } from '../models/budget.model';
import { Company } from '../models/company.model';
import { Collections, PDF_RENDERER_VERSION } from '@utils/const';
import { AuthService } from './auth.service';
import { BudgetService } from './budget.service';
import { commitInBackground, toMillis } from './firestore-utils';
import { NotifyService } from './notify.service';

/**
 * Saved PDFs are stored as snapshots of the data used to render them (a few KB each)
 * instead of PDF files (hundreds of KB to several MB with photos). Versions are only
 * read when the user opens the versions list of a budget.
 */
@Injectable({ providedIn: 'root' })
export class BudgetVersionService {
  private firestore = inject(Firestore);
  private auth = inject(AuthService);
  private budgetService = inject(BudgetService);
  private transloco = inject(TranslocoService);
  private notify = inject(NotifyService);

  /** In-memory list per budget so reopening the dialog costs no reads. */
  private readonly cache = new Map<string, BudgetVersion[]>();

  private colRef(budget: Budget) {
    return collection(
      this.firestore,
      Collections.Company,
      budget.companyId,
      Collections.Budgets,
      budget.id,
      Collections.Versions
    );
  }

  buildSnapshot(budget: Budget, company: Company, version: number): Omit<BudgetVersion, 'id' | 'createdAt'> {
    const { id: _id, ...companyData } = company;
    return {
      version,
      createdBy: this.auth.currentUser()?.email ?? '',
      lang: this.transloco.getActiveLang(),
      renderer: PDF_RENDERER_VERSION,
      budget: {
        number: budget.number,
        client: budget.client,
        date: budget.date,
        status: budget.status,
        groups: budget.groups,
        ungroupedTasks: budget.ungroupedTasks,
        images: budget.images ?? [],
        vatRate: budget.vatRate,
        subtotal: budget.subtotal,
        vatAmount: budget.vatAmount,
        total: budget.total,
      },
      company: companyData,
    };
  }

  /** Stores a new version: 1 write for the snapshot + 1 for the budget's counter. */
  save(budget: Budget, company: Company): BudgetVersion {
    const ref = doc(this.colRef(budget));
    const versionNumber = (budget.versionCount ?? 0) + 1;
    const snapshot = this.buildSnapshot(budget, company, versionNumber);
    const version: BudgetVersion = { ...snapshot, id: ref.id, createdAt: Date.now() };

    const batch = writeBatch(this.firestore);
    batch.set(ref, { ...snapshot, createdAt: serverTimestamp() });
    batch.set(
      doc(this.firestore, Collections.Company, budget.companyId, Collections.Budgets, budget.id),
      { versionCount: increment(1), updatedAt: serverTimestamp() },
      { merge: true }
    );
    commitInBackground(batch.commit(), error => {
      this.notify.error('errors.save', error);
      this.cache.delete(budget.id);
    });

    this.budgetService.applyLocalVersionCount(budget, versionNumber);
    const list = this.cache.get(budget.id);
    if (list) this.cache.set(budget.id, [version, ...list]);
    return version;
  }

  async list(budget: Budget): Promise<BudgetVersion[]> {
    const cached = this.cache.get(budget.id);
    if (cached) return cached;

    const q = query(this.colRef(budget), orderBy('createdAt', 'desc'));
    const snap = navigator.onLine ? await getDocs(q) : await getDocsFromCache(q);
    const list = snap.docs.map(d => {
      const data = d.data({ serverTimestamps: 'estimate' });
      return { ...data, id: d.id, createdAt: toMillis(data['createdAt']) ?? 0 } as BudgetVersion;
    });
    this.cache.set(budget.id, list);
    return list;
  }

  delete(budget: Budget, version: BudgetVersion): void {
    const batch = writeBatch(this.firestore);
    batch.delete(doc(this.colRef(budget), version.id));
    batch.set(
      doc(this.firestore, Collections.Company, budget.companyId, Collections.Budgets, budget.id),
      { versionCount: increment(-1), updatedAt: serverTimestamp() },
      { merge: true }
    );
    commitInBackground(batch.commit(), error => {
      this.notify.error('errors.delete', error);
      this.cache.delete(budget.id);
    });

    const remaining = (this.cache.get(budget.id) ?? []).filter(v => v.id !== version.id);
    this.cache.set(budget.id, remaining);
    this.budgetService.applyLocalVersionCount(budget, Math.max(0, (budget.versionCount ?? 1) - 1));
  }
}
