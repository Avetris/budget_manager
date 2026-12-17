export const environment = {
  production: true,
  useEmulators: false,
  /**
   * reCAPTCHA v3 site key for Firebase App Check (Firebase console > App Check).
   * Empty = App Check off. The key is public by design; enforce App Check for Firestore
   * in the console only after its metrics show the app's requests as verified.
   */
  appCheckSiteKey: '',
  /**
   * URL of the Cloudflare Worker that deletes unused images from Cloudinary
   * (cloudflare/image-cleaner, e.g. https://budget-image-cleaner.<account>.workers.dev).
   * Empty = images are never deleted; requests wait on each device until it is set.
   */
  imageCleanerUrl: 'https://budget-image-cleaner.budgetmanager.workers.dev',
  firebaseConfig: {
    apiKey: "AIzaSyAjN5drNNnjBQySPiGZoAxJLVFjY8xKJZg",
    authDomain: "budgetsmanager.firebaseapp.com",
    projectId: "budgetsmanager",
    storageBucket: "budgetsmanager.firebasestorage.app",
    messagingSenderId: "413165499375",
    appId: "1:413165499375:web:6423f56d56809525a4bc1a",
    measurementId: "G-BZ08VGFY0W"
  }
};