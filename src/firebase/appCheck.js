/**
 * App Check readiness module.
 *
 * App Check is NOT enabled by default. It activates only when
 * VITE_APP_CHECK_SITE_KEY is set and the app is running in production
 * (not emulator mode). This prevents breaking development and preview
 * workflows.
 *
 * Setup steps (Firebase Console):
 * 1. Go to Firebase Console → App Check
 * 2. Register your web app with reCAPTCHA v3 or reCAPTCHA Enterprise
 * 3. Add your production domain to the allowed domains list
 * 4. Set VITE_APP_CHECK_SITE_KEY in Vercel production env vars
 * 5. Enable enforcement on callable Functions via Firebase Console
 *
 * Emulator mode: App Check is disabled when emulator env vars are set.
 */
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { app } from './config.js';

let appCheckInstance = null;

export const initAppCheck = () => {
  const siteKey = import.meta.env.VITE_APP_CHECK_SITE_KEY;
  const emulatorHost = import.meta.env.VITE_FIRESTORE_EMULATOR_HOST;

  // Disable in emulator mode
  if (emulatorHost) {
    console.info('[AppCheck] Disabled in emulator mode');
    return null;
  }

  // Disable if no site key configured
  if (!siteKey) {
    console.info('[AppCheck] Disabled (no site key configured)');
    return null;
  }

  try {
    appCheckInstance = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
    console.info('[AppCheck] Initialized');
    return appCheckInstance;
  } catch (err) {
    console.warn('[AppCheck] Initialization failed:', err.message);
    return null;
  }
};

export const getAppCheckInstance = () => appCheckInstance;
