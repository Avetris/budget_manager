import { Injectable, signal } from '@angular/core';

/** Tracks the browser connection so services can skip server round-trips while offline. */
@Injectable({ providedIn: 'root' })
export class NetworkService {
  private readonly _online = signal<boolean>(typeof navigator === 'undefined' ? true : navigator.onLine);
  readonly online = this._online.asReadonly();

  private readonly backOnlineListeners: (() => void)[] = [];

  constructor() {
    window.addEventListener('online', () => {
      this._online.set(true);
      this.backOnlineListeners.forEach(fn => fn());
    });
    window.addEventListener('offline', () => this._online.set(false));
  }

  onBackOnline(fn: () => void): void {
    this.backOnlineListeners.push(fn);
  }
}
