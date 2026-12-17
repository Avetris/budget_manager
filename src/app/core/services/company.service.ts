import { effect, inject, Injectable, signal } from '@angular/core';
import { collection, doc, Firestore, getDocs, getDocsFromCache, setDoc } from '@angular/fire/firestore';
import { Company } from '../models/company.model';
import { UserService } from './user.service';
import { Collections } from '@utils/const';
import { readDoc } from './firestore-utils';

const ACTIVE_COMPANY_KEY = 'bm.activeCompany';

@Injectable({ providedIn: 'root' })
export class CompanyService {
  private firestore = inject(Firestore);
  private userService = inject(UserService);

  private readonly _companies = signal<Company[]>([]);
  readonly companies = this._companies.asReadonly();

  private readonly _activeCompany = signal<Company | null>(null);
  readonly activeCompany = this._activeCompany.asReadonly();

  private readonly _loaded = signal<boolean>(false);
  readonly loaded = this._loaded.asReadonly();

  constructor() {
    effect(() => {
      const user = this.userService.user();
      if (!user) return;
      const work = user.companyId ? this.loadCompanyForUser(user.companyId) : this.loadAllCompaniesForAdmin();
      work
        .catch(error => console.error('Error loading companies:', error))
        .finally(() => this._loaded.set(true));
    });
  }

  private async loadCompanyForUser(companyId: string): Promise<void> {
    const snap = await readDoc(doc(this.firestore, Collections.Company, companyId));
    if (snap?.exists()) {
      const company = { ...(snap.data() as Omit<Company, 'id'>), id: snap.id };
      this._companies.set([company]);
      this._activeCompany.set(company);
    }
  }

  private async loadAllCompaniesForAdmin(): Promise<void> {
    const col = collection(this.firestore, Collections.Company);
    const snap = navigator.onLine ? await getDocs(col) : await getDocsFromCache(col);
    const list = snap.docs.map(d => ({ ...(d.data() as Omit<Company, 'id'>), id: d.id }));
    this._companies.set(list);
    const remembered = localStorage.getItem(ACTIVE_COMPANY_KEY);
    this._activeCompany.set(list.find(c => c.id === remembered) ?? list[0] ?? null);
  }

  selectCompanyById(companyId: string): void {
    const selected = this._companies().find(c => c.id === companyId);
    if (selected) {
      localStorage.setItem(ACTIVE_COMPANY_KEY, companyId);
      this._activeCompany.set(selected);
    }
  }

  /** Admin only: creates a company with empty settings and makes it the active one. */
  async createCompany(data: Pick<Company, 'name' | 'nif' | 'email'>): Promise<Company> {
    const ref = doc(collection(this.firestore, Collections.Company));
    const company: Company = {
      id: ref.id,
      name: data.name.trim(),
      nif: data.nif.trim().toUpperCase(),
      email: data.email.trim(),
      icon: '', web: '', street: '', city: '', phone: '',
      header: [], conditions: '', garanty: '',
    };
    const { id, ...stored } = company;
    const write = setDoc(ref, stored);
    this._companies.update(list => [...list, company].sort((a, b) => a.name.localeCompare(b.name)));
    if (navigator.onLine) await write;
    else write.catch(error => console.error('Company creation rejected:', error));
    this.selectCompanyById(company.id);
    return company;
  }

  /** Resolves once written to the local cache; the server sync continues in the background. */
  async updateActiveCompany(data: Partial<Omit<Company, 'id'>>): Promise<void> {
    const current = this._activeCompany();
    if (!current) return;

    const write = setDoc(doc(this.firestore, Collections.Company, current.id), data, { merge: true });

    const updated = { ...current, ...data };
    this._activeCompany.set(updated);
    this._companies.update(list => list.map(c => (c.id === updated.id ? updated : c)));

    if (navigator.onLine) await write;
    else write.catch(error => console.error('Company update rejected:', error));
  }
}
