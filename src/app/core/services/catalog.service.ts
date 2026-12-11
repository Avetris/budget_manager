import { effect, inject, Signal, signal } from '@angular/core';
import { deleteField, doc, Firestore, setDoc } from '@angular/fire/firestore';
import { Collections } from '@utils/const';
import { CompanyService } from './company.service';
import { commitInBackground, readDoc } from './firestore-utils';
import { NotifyService } from './notify.service';

interface CatalogDocument<T> {
  items?: Record<string, Omit<T, 'id'>>;
}

/**
 * A whole catalog (all tasks, or all clients) of a company lives in ONE document:
 * companies/{companyId}/catalog/{name} = { items: { [id]: item } }.
 *
 * Loading the catalog costs 1 read instead of 1 read per item, and each change is a
 * single-field write. A Firestore document is limited to 1 MiB, which is room for
 * several thousand tasks or clients.
 */
export abstract class CatalogService<T extends { id: string }> {
  protected firestore = inject(Firestore);
  protected companyService = inject(CompanyService);
  protected notify = inject(NotifyService);

  private readonly _items = signal<T[]>([]);
  readonly items: Signal<T[]> = this._items.asReadonly();

  private readonly _loading = signal<boolean>(false);
  readonly loading = this._loading.asReadonly();

  private readonly cache = new Map<string, T[]>();

  protected abstract readonly catalogName: string;
  protected abstract sort(a: T, b: T): number;

  constructor() {
    effect(() => {
      const companyId = this.companyService.activeCompany()?.id;
      if (companyId) this.load(companyId);
      else this._items.set([]);
    });
  }

  private ref(companyId: string) {
    return doc(this.firestore, Collections.Company, companyId, Collections.Catalog, this.catalogName);
  }

  async load(companyId: string, forceRefresh = false): Promise<void> {
    if (!forceRefresh && this.cache.has(companyId)) {
      this._items.set(this.cache.get(companyId)!);
      return;
    }
    this._loading.set(true);
    try {
      const snap = await readDoc(this.ref(companyId));
      const data = (snap?.data() as CatalogDocument<T> | undefined)?.items ?? {};
      const list = Object.entries(data)
        .map(([id, item]) => ({ ...item, id }) as T)
        .sort((a, b) => this.sort(a, b));
      this.publish(companyId, list);
    } catch (error) {
      this.notify.error('errors.load', error);
    } finally {
      this._loading.set(false);
    }
  }

  refresh(): Promise<void> {
    const companyId = this.companyService.activeCompany()?.id;
    return companyId ? this.load(companyId, true) : Promise.resolve();
  }

  /** Creates or replaces an item. Returns it with its id. */
  save(item: Omit<T, 'id'> & { id?: string }): T {
    const companyId = this.requireCompany();
    const id = item.id || doc(this.ref(companyId).parent).id;
    const { id: _ignored, ...data } = item as T;
    const stored = { ...data, id } as T;

    commitInBackground(
      setDoc(this.ref(companyId), { items: { [id]: data } }, { mergeFields: [`items.${id}`] }),
      error => this.onWriteError(companyId, error)
    );

    const current = this.cache.get(companyId) ?? [];
    const exists = current.some(i => i.id === id);
    const list = (exists ? current.map(i => (i.id === id ? stored : i)) : [...current, stored]).sort((a, b) =>
      this.sort(a, b)
    );
    this.publish(companyId, list);
    return stored;
  }

  remove(id: string): void {
    const companyId = this.requireCompany();
    commitInBackground(
      setDoc(this.ref(companyId), { items: { [id]: deleteField() } }, { merge: true }),
      error => this.onWriteError(companyId, error)
    );
    this.publish(companyId, (this.cache.get(companyId) ?? []).filter(i => i.id !== id));
  }

  getById(id: string | undefined): T | undefined {
    return id ? this._items().find(i => i.id === id) : undefined;
  }

  private publish(companyId: string, list: T[]): void {
    this.cache.set(companyId, list);
    if (this.companyService.activeCompany()?.id === companyId) this._items.set(list);
  }

  private requireCompany(): string {
    const companyId = this.companyService.activeCompany()?.id;
    if (!companyId) throw new Error('No active company selected');
    return companyId;
  }

  private onWriteError(companyId: string, error: unknown): void {
    this.notify.error('errors.save', error);
    this.load(companyId, true);
  }
}
