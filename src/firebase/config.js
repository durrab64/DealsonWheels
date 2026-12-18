import { initializeApp } from "firebase/app";

import { getFirebaseProjectId } from './environment.js';
import { resolveEmulatorConfig } from './emulators.js';

// Validate the EFFECTIVE environment before initializing Firebase. In demo
// mode this fails closed (exact demo project, no inherited production
// endpoints, explicit loopback emulator hosts), so a misconfigured demo can
// never initialize real Firebase services.
resolveEmulatorConfig(import.meta.env);

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: getFirebaseProjectId(),
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Fail clearly if required configuration is missing
const required = ["apiKey", "authDomain", "projectId", "appId"];
for (const key of required) {
  if (!firebaseConfig[key]) {
    throw new Error(
      `Missing Firebase config: ${key}. Check VITE_FIREBASE_* environment variables in .env.local`
    );
  }
}

// Initialize Firebase app
export const app = initializeApp(firebaseConfig);
