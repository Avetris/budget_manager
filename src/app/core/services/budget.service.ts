import { computed, effect, inject, Injectable, signal } from '@angular/core';
import {
  collection,
  doc,
  Firestore,
  getDocsFromCache,
  getDocsFromServer,
  query,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from '@angular/fire/firestore';
import { Budget, BudgetContent, BudgetStatus } from '../models/budget.model';
import { Collections } from '@utils/const';
import { CompanyService } from './company.service';
import { commitInBackground, toMillis } from './firestore-utils';
import { NetworkService } from './network.service';
import { NotifyService } from './notify.service';
import { nextBudgetNumber } from '@utils/budget-math';

/**
 * Budgets use an incremental sync on top of Firestore's persistent (IndexedDB) cache:
 *  1. Everything already known is read from the local cache (0 billed reads).
 *  2. Only documents with `updatedAt` newer than the newest cached one are requested from
 *     the server. With no changes this costs 1 read instead of 1 read per budget.
 * Deleting leaves a small marker (`deleted: true`) so that step 2 also tells other devices.
 */
@Injectable({ providedIn: 'root' })
export class BudgetService {
  private firestore = inject(Firestore);
  private companyService = inject(CompanyService);
  private network = inject(NetworkService);
  private notify = inject(NotifyService);

  private readonly cache = new Map<string, Map<string, Budget>>();

  private readonly _budgets = signal<Budget[]>([]);
  readonly budgets = this._budgets.asReadonly();

  private readonly _syncing = signal<boolean>(false);
  readonly syncing = this._syncing.asReadonly();

  private readonly _initialized = signal<boolean>(false);
  readonly initialized = this._initialized.asReadonly();

  readonly lastSync = signal<Date | null>(null);

  /** Sorted newest first by date and number. */
  readonly sortedBudgets = computed(() =>
    [...this._budgets()].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number))
  );

  constructor() {
    effect(() => {
      const companyId = this.companyService.activeCompany()?.id;
      if (companyId) this.load(companyId);
      else this._budgets.set([]);
    });
    this.network.onBackOnline(() => this.sync());
  }

  private colPath(companyId: string): string {
    return `${Collections.Company}/${companyId}/${Collections.Budgets}`;
  }

  private fromSnapshot(snap: QueryDocumentSnapshot): Budget {
    const data = snap.data({ serverTimestamps: 'estimate' });
    return {
      ...data,
      id: snap.id,
      createdAt: toMillis(data['createdAt']),
      updatedAt: toMillis(data['updatedAt']),
    } as Budget;
  }

  private async load(companyId: string): Promise<void> {
    if (this.cache.has(companyId)) {
      this.publish(companyId);
      return;
    }
    this._initialized.set(false);
    const map = new Map<string, Budget>();
    let newestSynced = 0;
    try {
      const cached = await getDocsFromCache(collection(this.firestore, this.colPath(companyId)));
      for (const d of cached.docs) {
        const budget = this.fromSnapshot(d);
        map.set(d.id, budget);
        if (!d.metadata.hasPendingWrites) newestSynced = Math.max(newestSynced, budget.updatedAt ?? 0);
      }
    } catch {
      // No cache yet (first visit or cache cleared): the server sync below reads everything.
    }
    this.cache.set(companyId, map);
    this.syncState.set(companyId, newestSynced);
    this.publish(companyId);
    this._initialized.set(true);
    await this.sync();
  }

  /** Newest server `updatedAt` seen per company. */
  private readonly syncState = new Map<string, number>();

  /** Fetches only the budgets changed on the server since the last sync. */
  async sync(): Promise<void> {
    const companyId = this.companyService.activeCompany()?.id;
    if (!companyId || !this.network.online() || this._syncing()) return;

    this._syncing.set(true);
    try {
      const since = this.syncState.get(companyId) ?? 0;
      const col = collection(this.firestore, this.colPath(companyId));
      const q = since > 0 ? query(col, where('updatedAt', '>', Timestamp.fromMillis(since))) : col;
      const snap = await getDocsFromServer(q);

      const map = this.cache.get(companyId) ?? new Map<string, Budget>();
      let newest = since;
      for (const d of snap.docs) {
        const budget = this.fromSnapshot(d);
        map.set(d.id, budget);
        newest = Math.max(newest, budget.updatedAt ?? 0);
      }
      this.cache.set(companyId, map);
      this.syncState.set(companyId, newest);
      this.lastSync.set(new Date());
      this.publish(companyId);
    } catch (error) {
      this.notify.error('errors.sync', error);
    } finally {
      this._syncing.set(false);
    }
  }

  private publish(companyId: string): void {
    if (this.companyService.activeCompany()?.id !== companyId) return;
    const list = [...(this.cache.get(companyId)?.values() ?? [])].filter(b => !b.deleted);
    this._budgets.set(list);
  }

  private setLocal(budget: Budget): void {
    const map = this.cache.get(budget.companyId);
    if (!map) return;
    map.set(budget.id, budget);
    this.publish(budget.companyId);
  }

  private write(budget: Budget, data: Record<string, unknown>): void {
    const ref = doc(this.firestore, this.colPath(budget.companyId), budget.id);
    commitInBackground(setDoc(ref, { ...data, updatedAt: serverTimestamp() }, { merge: true }), error => {
      this.notify.error('errors.save', error);
      this.cache.delete(budget.companyId);
      this.load(budget.companyId);
    });
  }

  /** Reserves an id up front so images can be uploaded into the budget's folder before saving. */
  newId(): string {
    const companyId = this.requireCompany();
    return doc(collection(this.firestore, this.colPath(companyId))).id;
  }

  create(content: BudgetContent, id = this.newId()): Budget {
    const companyId = this.requireCompany();
    const budget: Budget = {
      ...content,
      id,
      companyId,
      status: 'draft',
      versionCount: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const { id: _id, createdAt: _c, updatedAt: _u, ...data } = budget;
    this.write(budget, { ...data, createdAt: serverTimestamp(), deleted: false });
    this.setLocal(budget);
    return budget;
  }

  update(budget: Budget, content: BudgetContent): Budget {
    const updated: Budget = { ...budget, ...content, updatedAt: Date.now() };
    this.write(updated, { ...content });
    this.setLocal(updated);
    return updated;
  }

  updateStatus(budget: Budget, status: BudgetStatus): void {
    const updated: Budget = { ...budget, status, updatedAt: Date.now() };
    this.write(updated, { status });
    this.setLocal(updated);
  }

  /**
   * Deletes the budget and all its saved versions. Only a marker with the number stays,
   * so other devices remove it on their next sync and the number is never reused.
   * Needs a connection when the budget has versions (their ids are read from the server).
   * Returns the images the budget and its versions used, for the caller to release.
   */
  async delete(budget: Budget): Promise<string[]> {
    const ref = doc(this.firestore, this.colPath(budget.companyId), budget.id);
    const batch = writeBatch(this.firestore);
    if ((budget.versionCount ?? 0) > 0) {
      const versions = await getDocsFromServer(collection(ref, Collections.Versions));
      versions.docs.forEach(v => batch.delete(v.ref));
    }
    const marker = { companyId: budget.companyId, number: budget.number, deleted: true };
    batch.set(ref, { ...marker, updatedAt: serverTimestamp() });
    commitInBackground(batch.commit(), error => {
      this.notify.error('errors.delete', error);
      this.cache.delete(budget.companyId);
      this.load(budget.companyId);
    });
    this.setLocal({ ...marker, id: budget.id, updatedAt: Date.now() } as Budget);
    return [...(budget.images ?? []), ...(budget.versionImages ?? [])];
  }

  /** Used by the versions service, which writes these fields in its own batch. */
  applyLocalVersionInfo(budget: Budget, versionCount: number, versionImages: string[]): void {
    const current = this.cache.get(budget.companyId)?.get(budget.id) ?? budget;
    this.setLocal({ ...current, versionCount, versionImages, updatedAt: Date.now() });
  }

  /** Every budget of a company known on this device, deleted markers included; null if not loaded. */
  allForCompany(companyId: string): Budget[] | null {
    const map = this.cache.get(companyId);
    return map ? [...map.values()] : null;
  }

  getById(id: string): Budget | undefined {
    return this._budgets().find(b => b.id === id);
  }

  /** Next number for the year (e.g. 2026-007), from the budgets already known locally. */
  nextNumber(date = new Date()): string {
    // Includes soft-deleted budgets, so a deleted number is never reused.
    const all = [...(this.cache.get(this.companyService.activeCompany()?.id ?? '')?.values() ?? [])];
    return nextBudgetNumber(all.map(b => b.number), date);
  }

  isNumberTaken(number: string, exceptId?: string): boolean {
    return this._budgets().some(b => b.number.trim() === number.trim() && b.id !== exceptId);
  }

  private requireCompany(): string {
    const companyId = this.companyService.activeCompany()?.id;
    if (!companyId) throw new Error('No active company selected');
    return companyId;
  }
}
