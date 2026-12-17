import { inject, Injectable } from '@angular/core';
import { Auth } from '@angular/fire/auth';
import { environment } from '../../../environments/environment';
import { BudgetService } from './budget.service';
import { CompanyService } from './company.service';
import { NetworkService } from './network.service';

const PENDING_KEY = 'bm.pendingImageDeletes';

interface PendingDelete {
  companyId: string;
  url: string;
}

type DeleteResult = 'deleted' | 'not_found' | 'forbidden' | 'invalid' | 'error';

/**
 * Deletes images from Cloudinary as soon as nothing uses them any more:
 *  - no budget of the company lists it (a duplicated budget shares its photos),
 *  - no saved PDF version lists it (each budget keeps `versionImages`, the photos and
 *    logos used by its versions), and
 *  - it is not the current logo of the company.
 *
 * The deletion itself runs in a Cloudflare Worker (cloudflare/image-cleaner), because it
 * needs the Cloudinary API secret. While offline, or if the Worker fails, the request is
 * kept on this device and retried later; usage is checked again before each attempt.
 */
@Injectable({ providedIn: 'root' })
export class ImageReleaseService {
  private auth = inject(Auth);
  private budgetService = inject(BudgetService);
  private companyService = inject(CompanyService);
  private network = inject(NetworkService);
  private flushing = false;

  constructor() {
    this.network.onBackOnline(() => this.flush());
    // Retry what an earlier session could not send.
    setTimeout(() => this.flush(), 10_000);
  }

  /** Call after the change that stopped using these images has been applied locally. */
  release(companyId: string, urls: (string | undefined | null)[]): void {
    const candidates = [...new Set(urls.filter((u): u is string => !!u))];
    if (candidates.length === 0) return;
    const pending = this.readPending();
    for (const url of candidates) {
      if (!pending.some(p => p.url === url && p.companyId === companyId)) pending.push({ companyId, url });
    }
    this.writePending(pending);
    this.flush();
  }

  /**
   * True when a budget, a saved version or the company logo still uses the image.
   * Unknown (budgets of that company not loaded on this device) counts as used.
   */
  isInUse(companyId: string, url: string): boolean {
    const budgets = this.budgetService.allForCompany(companyId);
    if (!budgets) return true;
    if (this.companyService.companies().some(c => c.id === companyId && c.icon === url)) return true;
    return budgets.some(b => (b.images ?? []).includes(url) || (b.versionImages ?? []).includes(url));
  }

  async flush(): Promise<void> {
    if (this.flushing || !this.network.online() || !environment.imageCleanerUrl) return;
    const user = this.auth.currentUser;
    if (!user) return;
    this.flushing = true;
    try {
      const pending = this.readPending();
      const byCompany = new Map<string, string[]>();
      const stillUsed = new Set<string>();
      for (const p of pending) {
        // Re-checked now: the image may have been added to another budget since.
        if (this.isInUse(p.companyId, p.url)) {
          if (this.budgetService.allForCompany(p.companyId)) stillUsed.add(`${p.companyId}|${p.url}`);
          continue;
        }
        byCompany.set(p.companyId, [...(byCompany.get(p.companyId) ?? []), p.url]);
      }

      const done = new Set<string>();
      const token = await user.getIdToken();
      for (const [companyId, urls] of byCompany) {
        for (let i = 0; i < urls.length; i += 50) {
          const chunk = urls.slice(i, i + 50);
          const results = await this.callWorker(token, companyId, chunk);
          for (const url of chunk) {
            const result = results?.[url];
            // Only 'error' (or no answer) is worth retrying.
            if (result && result !== 'error') {
              if (result === 'forbidden' || result === 'invalid') console.warn(`Image not deleted (${result}):`, url);
              done.add(`${companyId}|${url}`);
            }
          }
        }
      }

      // Images that are in use again are dropped: releasing them later queues them anew.
      this.writePending(
        this.readPending().filter(p => !done.has(`${p.companyId}|${p.url}`) && !stillUsed.has(`${p.companyId}|${p.url}`))
      );
    } catch (error) {
      console.warn('Image cleanup will be retried later', error);
    } finally {
      this.flushing = false;
    }
  }

  private async callWorker(token: string, companyId: string, urls: string[]): Promise<Record<string, DeleteResult> | null> {
    try {
      const res = await fetch(`${environment.imageCleanerUrl.replace(/\/$/, '')}/delete`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ companyId, urls }),
      });
      if (!res.ok) {
        console.warn('Image cleaner answered', res.status);
        return null;
      }
      return (await res.json()).results ?? null;
    } catch (error) {
      console.warn('Image cleaner unreachable', error);
      return null;
    }
  }

  private readPending(): PendingDelete[] {
    try {
      const list = JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]');
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  private writePending(list: PendingDelete[]): void {
    if (list.length === 0) localStorage.removeItem(PENDING_KEY);
    else localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  }
}
