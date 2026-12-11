import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { addDoc, collection, Firestore } from '@angular/fire/firestore';
import { DeletedImage } from '@core/models/deleted-images.model';
import { Collections } from '@utils/const';

const MAX_UPLOAD_SIDE = 2000;

@Injectable({ providedIn: 'root' })
export class BudgetStorageService {
  private readonly http = inject(HttpClient);
  private readonly firestore = inject(Firestore);

  private readonly cloudName = 'avetrisbm';
  private readonly uploadPreset = 'budget_manager';

  /** Uploads images to Cloudinary (needs a connection), shrinking big photos first. */
  async uploadBudgetImages(companyId: string, budgetId: string, files: File[]): Promise<string[]> {
    const targetFolder = `budget_manager/${companyId}/${budgetId}`;

    return Promise.all(
      files.map(async file => {
        const formData = new FormData();
        formData.append('file', await this.shrink(file));
        formData.append('upload_preset', this.uploadPreset);
        formData.append('asset_folder', targetFolder);

        const response = await firstValueFrom(
          this.http.post<{ secure_url: string }>(
            `https://api.cloudinary.com/v1_1/${this.cloudName}/image/upload`,
            formData
          )
        );
        return response.secure_url;
      })
    );
  }

  /** Phone photos are often 4000px+ and 5 MB; 2000px JPEG is plenty for an A4 annex. */
  private async shrink(file: File): Promise<Blob> {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, MAX_UPLOAD_SIDE / Math.max(bitmap.width, bitmap.height));
      if (scale === 1 && file.size < 1_500_000) return file;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      return await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.85)
      );
    } catch {
      return file;
    }
  }

  getPublicIdFromUrl(url: string): string | undefined {
    const match = url.match(/\/v\d+\/(.+)\.[a-z]+$/i);
    return match ? match[1] : undefined;
  }

  /**
   * Queues removed images for a future cleanup job (deleting from Cloudinary needs the
   * API secret, so it cannot happen in the browser). Images still referenced by a saved
   * version must not be deleted: the cleanup job has to check the versions first.
   */
  trackDeletedImages(urls: string[], companyId: string, budgetId: string): void {
    const deletedCollection = collection(this.firestore, Collections.DeletedImages);
    for (const url of urls) {
      const record: DeletedImage = {
        url,
        publicId: this.getPublicIdFromUrl(url),
        companyId,
        budgetId,
        deletedAt: new Date().toISOString(),
      };
      addDoc(deletedCollection, record).catch(error => console.warn('Could not track deleted image', error));
    }
  }
}
