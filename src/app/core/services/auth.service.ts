import { inject, Injectable } from '@angular/core';
import { Auth, authState, signInWithEmailAndPassword, signOut, UserCredential } from '@angular/fire/auth';
import { CanActivateFn, Router } from '@angular/router';
import { map, take } from 'rxjs';

export const authGuard: CanActivateFn = () => {
  const auth = inject(Auth);
  const router = inject(Router);
  return authState(auth).pipe(
    take(1),
    map(user => (user ? true : router.createUrlTree(['/login'])))
  );
};

export const loginGuard: CanActivateFn = () => {
  const auth = inject(Auth);
  const router = inject(Router);
  return authState(auth).pipe(
    take(1),
    map(user => (user ? router.createUrlTree(['/']) : true))
  );
};

@Injectable({ providedIn: 'root' })
export class AuthService {
  private auth = inject(Auth);

  readonly user$ = authState(this.auth);

  currentUser() {
    return this.auth.currentUser;
  }

  login(email: string, password: string): Promise<UserCredential> {
    return signInWithEmailAndPassword(this.auth, email, password);
  }

  /**
   * Signs out and reloads the app so every in-memory cache from the previous user is gone.
   * The Firestore local cache is kept: rules still protect the server and the next login
   * of the same user starts from it.
   */
  async logout(): Promise<void> {
    await signOut(this.auth);
    window.location.assign('/login');
  }
}
