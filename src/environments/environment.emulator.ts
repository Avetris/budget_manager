// Used by `ng serve -c emulator`: talks to the local Firebase emulators only.
export const environment = {
  production: false,
  useEmulators: true,
  firebaseConfig: {
    apiKey: 'demo-key',
    authDomain: 'demo-budgets.firebaseapp.com',
    projectId: 'demo-budgets',
    storageBucket: 'demo-budgets.appspot.com',
    messagingSenderId: '0',
    appId: '1:0:web:0',
  },
};
