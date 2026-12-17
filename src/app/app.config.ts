import { ApplicationConfig, provideZonelessChangeDetection, isDevMode, LOCALE_ID } from '@angular/core';
import { provideRouter, withViewTransitions } from '@angular/router';

import { routes } from './app.routes';
import { provideServiceWorker } from '@angular/service-worker';
import { environment } from '../environments/environment';

import { provideFirebaseApp, initializeApp, getApp } from '@angular/fire/app';
import {
  provideFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  initializeFirestore,
  CACHE_SIZE_UNLIMITED,
  connectFirestoreEmulator,
} from '@angular/fire/firestore';
import { connectAuthEmulator, getAuth, provideAuth } from '@angular/fire/auth';
import { initializeAppCheck, provideAppCheck, ReCaptchaV3Provider } from '@angular/fire/app-check';
import { provideHttpClient } from '@angular/common/http';
import { TranslocoHttpLoader } from './transloco-loader';
import { provideTransloco } from '@jsverse/transloco';
import localeEs from '@angular/common/locales/es';
import { registerLocaleData } from '@angular/common';

registerLocaleData(localeEs, 'es-ES');

/**
 * App Check proves requests come from this app, so nobody can use the public API key
 * from a script to burn the free Firestore quota. On localhost a debug token is used
 * instead of reCAPTCHA: it is printed in the browser console the first time, and must be
 * added once in Firebase console > App Check > Manage debug tokens.
 */
const appCheckProviders = environment.appCheckSiteKey && !environment.useEmulators
  ? [
      provideAppCheck(() => {
        if (location.hostname === 'localhost') {
          (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
        }
        return initializeAppCheck(getApp(), {
          provider: new ReCaptchaV3Provider(environment.appCheckSiteKey),
          isTokenAutoRefreshEnabled: true,
        });
      }),
    ]
  : [];

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: LOCALE_ID, useValue: 'es-ES' },
    provideZonelessChangeDetection(),
    provideRouter(routes, withViewTransitions()),
    // Caches the app shell, translations, fonts and images so the app opens offline.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    provideFirebaseApp(() => initializeApp(environment.firebaseConfig)),
    ...appCheckProviders,
    provideAuth(() => {
      const auth = getAuth();
      if (environment.useEmulators) connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
      return auth;
    }),
    provideFirestore(() => {
      const firestore = initializeFirestore(getApp(), {
        // IndexedDB cache: reads work offline, writes are queued and synced later.
        // Unlimited so documents are never evicted: the incremental budget sync relies on it.
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
          cacheSizeBytes: CACHE_SIZE_UNLIMITED,
        }),
        // Optional fields left undefined are skipped instead of making the write fail.
        ignoreUndefinedProperties: true,
      });
      if (environment.useEmulators) connectFirestoreEmulator(firestore, 'localhost', 8080);
      return firestore;
    }),
    provideHttpClient(),
    provideTransloco({
      config: {
        availableLangs: ['en', 'es'],
        defaultLang: 'es',
        fallbackLang: 'es',
        reRenderOnLangChange: false,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),
  ],
};
