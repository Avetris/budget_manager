import { inject, Injectable } from '@angular/core';
import {
  arrayRemove,
  arrayUnion,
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
import { ImageReleaseService } from './image-release.service';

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
  private imageRelease = inject(ImageReleaseService);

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

  /** Photos and logo a version shows: they must stay in Cloudinary while it exists. */
  private imagesOf(version: Pick<BudgetVersion, 'budget' | 'company'>): string[] {
    return [...(version.budget.images ?? []), version.company.icon].filter((u): u is string => !!u);
  }

  /**
   * Stores a new version: 1 write for the snapshot + 1 for the budget, which records the
   * version count and the images versions use (so they are not deleted while needed).
   */
  save(budget: Budget, company: Company): BudgetVersion {
    const ref = doc(this.colRef(budget));
    const versionNumber = (budget.versionCount ?? 0) + 1;
    const snapshot = this.buildSnapshot(budget, company, versionNumber);
    const version: BudgetVersion = { ...snapshot, id: ref.id, createdAt: Date.now() };

    const batch = writeBatch(this.firestore);
    batch.set(ref, { ...snapshot, createdAt: serverTimestamp() });
    const images = this.imagesOf(snapshot);
    batch.set(
      doc(this.firestore, Collections.Company, budget.companyId, Collections.Budgets, budget.id),
      {
        versionCount: increment(1),
        ...(images.length ? { versionImages: arrayUnion(...images) } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    commitInBackground(batch.commit(), error => {
      this.notify.error('errors.save', error);
      this.cache.delete(budget.id);
    });

    const versionImages = [...new Set([...(budget.versionImages ?? []), ...images])];
    this.budgetService.applyLocalVersionInfo(budget, versionNumber, versionImages);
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

  /**
   * Deletes a version. Images only that version used are removed from `versionImages`
   * and released (deleted from Cloudinary if no budget uses them either).
   * The versions list must have been loaded (the versions dialog does it).
   */
  delete(budget: Budget, version: BudgetVersion): void {
    const loaded = this.cache.get(budget.id);
    const remaining = (loaded ?? []).filter(v => v.id !== version.id);
    const stillShown = new Set(remaining.flatMap(v => this.imagesOf(v)));
    // Without the full list we cannot know what the other versions use: keep everything.
    const freed = loaded ? this.imagesOf(version).filter(url => !stillShown.has(url)) : [];

    const batch = writeBatch(this.firestore);
    batch.delete(doc(this.colRef(budget), version.id));
    batch.set(
      doc(this.firestore, Collections.Company, budget.companyId, Collections.Budgets, budget.id),
      {
        versionCount: increment(-1),
        ...(freed.length ? { versionImages: arrayRemove(...freed) } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    commitInBackground(batch.commit(), error => {
      this.notify.error('errors.delete', error);
      this.cache.delete(budget.id);
    });

    if (loaded) this.cache.set(budget.id, remaining);
    const versionImages = (budget.versionImages ?? []).filter(url => !freed.includes(url));
    this.budgetService.applyLocalVersionInfo(budget, Math.max(0, (budget.versionCount ?? 1) - 1), versionImages);
    this.imageRelease.release(budget.companyId, freed);
  }
}
