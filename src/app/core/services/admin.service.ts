import { inject, Injectable, signal } from '@angular/core';
import { collection, deleteDoc, doc, Firestore, getDocs, setDoc, updateDoc } from '@angular/fire/firestore';
import { UserConfig } from '@core/models/user-config.model';
import { Collections } from '@utils/const';

/** A pending invitation: user_temp/{email}. Copied to user/{uid} on the first login. */
export interface Invitation {
  email: string;
  isAdmin: boolean;
  companyId?: string;
}

/**
 * Admin-only management of users and invitations. The lists are read when the admin
 * page is opened (one read per user or invitation), never during normal use.
 */
@Injectable({ providedIn: 'root' })
export class AdminService {
  private firestore = inject(Firestore);

  private readonly _users = signal<UserConfig[]>([]);
  readonly users = this._users.asReadonly();

  private readonly _invitations = signal<Invitation[]>([]);
  readonly invitations = this._invitations.asReadonly();

  private readonly _loading = signal(false);
  readonly loading = this._loading.asReadonly();

  async load(): Promise<void> {
    this._loading.set(true);
    try {
      const [users, invitations] = await Promise.all([
        getDocs(collection(this.firestore, Collections.Users)),
        getDocs(collection(this.firestore, Collections.UsersTemp)),
      ]);
      this._users.set(
        users.docs
          .map(d => ({ ...(d.data() as Omit<UserConfig, 'id'>), id: d.id }))
          .sort((a, b) => (a.email ?? '').localeCompare(b.email ?? ''))
      );
      this._invitations.set(
        invitations.docs.map(d => d.data() as Invitation).sort((a, b) => a.email.localeCompare(b.email))
      );
    } finally {
      this._loading.set(false);
    }
  }

  /** The document id is the lower-cased email: that is what the first login looks up. */
  async invite(email: string, companyId: string | null, isAdmin: boolean): Promise<void> {
    const normalized = email.trim().toLowerCase();
    // Exactly what the user will copy into user/{uid}; the rules compare both documents.
    const invitation: Invitation = { email: normalized, isAdmin, ...(companyId ? { companyId } : {}) };
    await setDoc(doc(this.firestore, Collections.UsersTemp, normalized), invitation);
    this._invitations.update(list =>
      [...list.filter(i => i.email !== normalized), invitation].sort((a, b) => a.email.localeCompare(b.email))
    );
  }

  async cancelInvitation(email: string): Promise<void> {
    await deleteDoc(doc(this.firestore, Collections.UsersTemp, email));
    this._invitations.update(list => list.filter(i => i.email !== email));
  }

  async updateUser(id: string, changes: { companyId?: string | null; isAdmin?: boolean }): Promise<void> {
    const data: Record<string, unknown> = {};
    if (changes.isAdmin !== undefined) data['isAdmin'] = changes.isAdmin;
    if (changes.companyId !== undefined) data['companyId'] = changes.companyId ?? null;
    await updateDoc(doc(this.firestore, Collections.Users, id), data);
    this._users.update(list =>
      list.map(u =>
        u.id === id
          ? {
              ...u,
              ...(changes.isAdmin !== undefined ? { isAdmin: changes.isAdmin } : {}),
              ...(changes.companyId !== undefined ? { companyId: changes.companyId ?? undefined } : {}),
            }
          : u
      )
    );
  }

  /** Removes the user's access. Their sign-in account stays; they simply see "no access". */
  async removeUser(id: string): Promise<void> {
    await deleteDoc(doc(this.firestore, Collections.Users, id));
    this._users.update(list => list.filter(u => u.id !== id));
  }
}
