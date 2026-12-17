import { toObservable } from '@angular/core/rxjs-interop';
import { CanActivateFn, Router } from '@angular/router';
import { filter, map, take } from 'rxjs';
import { inject, Injectable, signal } from '@angular/core';
import { deleteDoc, doc, Firestore, setDoc } from '@angular/fire/firestore';
import { UserConfig } from '../models/user-config.model';
import { AuthService } from './auth.service';
import { Collections } from '@utils/const';
import { readDoc } from './firestore-utils';

export type SessionState = 'loading' | 'ready' | 'no-access' | 'signed-out';

@Injectable({ providedIn: 'root' })
export class UserService {
  private firestore = inject(Firestore);
  private auth = inject(AuthService);

  private readonly _user = signal<UserConfig | null>(null);
  readonly user = this._user.asReadonly();

  private readonly _state = signal<SessionState>('loading');
  readonly state = this._state.asReadonly();

  constructor() {
    // Wait for Firebase Auth to restore the session (also works offline) before reading.
    this.auth.user$.subscribe(authUser => {
      if (!authUser) {
        this._user.set(null);
        this._state.set('signed-out');
        return;
      }
      if (this._user()?.id === authUser.uid) return;
      this._state.set('loading');
      this.loadUserConfig(authUser.uid, authUser.email ?? '');
    });
  }

  private async loadUserConfig(uid: string, email: string): Promise<void> {
    try {
      const ref = doc(this.firestore, Collections.Users, uid);
      const snap = await readDoc(ref);
      if (snap?.exists()) {
        this._user.set({ ...(snap.data() as Omit<UserConfig, 'id'>), id: uid });
        this._state.set('ready');
        return;
      }

      // First login: an admin pre-registered this email in user_temp. Claim it.
      const tmpRef = doc(this.firestore, Collections.UsersTemp, email.toLowerCase());
      const invite = await readDoc(tmpRef);
      if (!invite?.exists()) {
        this._state.set('no-access');
        return;
      }
      const data = invite.data() as Omit<UserConfig, 'id'>;
      await setDoc(ref, data);
      deleteDoc(tmpRef).catch(err => console.warn('Could not remove invitation', err));
      this._user.set({ ...data, id: uid });
      this._state.set('ready');
    } catch (error) {
      console.error('Error getting user config:', error);
      this._state.set('no-access');
    }
  }
}

/** Lets only admins in; waits for the user profile to load first. */
export const adminGuard: CanActivateFn = () => {
  const userService = inject(UserService);
  const router = inject(Router);
  return toObservable(userService.state).pipe(
    filter(state => state !== 'loading'),
    take(1),
    map(() => (userService.user()?.isAdmin ? true : router.createUrlTree(['/'])))
  );
};
