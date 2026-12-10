/**
 * Environment separation and safety guards.
 *
 * This module ensures that:
 * - Production always uses the configured production project ID.
 * - Staging requires an explicit staging project ID and fails closed if missing.
 * - Staging rejects the production project ID.
 * - Emulator mode is explicit and isolated.
 * - No silent fallback from staging to production.
 */

export const PRODUCTION_PROJECT_ID = 'dealsonwheels-92e55';

export const getEnvironmentMode = () => {
  // Vite mode: 'development', 'staging', 'production', 'test'
  const mode = import.meta.env.MODE || 'development';
  // Treat 'test' as 'development' for environment purposes
  if (mode === 'test') return 'development';
  return mode;
};

export const isEmulatorMode = () => {
  const firestoreHost = import.meta.env.VITE_FIRESTORE_EMULATOR_HOST;
  const functionsHost = import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST;
  const useFlag = import.meta.env.VITE_USE_FIRESTORE_EMULATOR === 'true';

  // Explicit emulator flag requires both hosts to be configured
  if (useFlag) {
    return !!(firestoreHost && functionsHost);
  }

  // Both hosts must be set together (no partial configuration)
  if (firestoreHost && functionsHost) return true;

  return false;
};

export const isPartialEmulatorConfig = () => {
  const firestoreHost = import.meta.env.VITE_FIRESTORE_EMULATOR_HOST;
  const functionsHost = import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST;
  const useFlag = import.meta.env.VITE_USE_FIRESTORE_EMULATOR === 'true';

  // If emulator flag is set but hosts are missing, that's partial/incomplete
  if (useFlag && (!firestoreHost || !functionsHost)) return true;

  // Partial: exactly one of the two hosts is set
  return !!(firestoreHost) !== !!(functionsHost);
};

export const isContradictoryEmulatorConfig = () => {
  const firestoreHost = import.meta.env.VITE_FIRESTORE_EMULATOR_HOST;
  const functionsHost = import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST;
  const useFlag = import.meta.env.VITE_USE_FIRESTORE_EMULATOR === 'true';

  // Contradictory: flag says use emulator but no hosts configured
  if (useFlag && !firestoreHost && !functionsHost) return true;

  // Contradictory: hosts configured but flag explicitly disabled
  if (!useFlag && (firestoreHost || functionsHost) && import.meta.env.VITE_USE_FIRESTORE_EMULATOR === 'false') return true;

  return false;
};

export const getFirebaseProjectId = () => {
  const mode = getEnvironmentMode();
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;

  if (isPartialEmulatorConfig()) {
    throw new Error(
      'Incomplete emulator configuration: both VITE_FIRESTORE_EMULATOR_HOST ' +
      'and VITE_FUNCTIONS_EMULATOR_HOST must be set together.'
    );
  }

  if (isContradictoryEmulatorConfig()) {
    throw new Error(
      'Contradictory emulator configuration: emulator flag and hosts disagree.'
    );
  }

  if (isEmulatorMode()) {
    // Emulator mode: any project ID is acceptable
    return projectId || 'demo-test';
  }

  if (mode === 'staging') {
    // Staging: require explicit staging project ID, reject production
    if (!projectId) {
      throw new Error(
        'Staging mode requires VITE_FIREBASE_PROJECT_ID to be set. ' +
        'Staging must not fall back to production.'
      );
    }
    if (projectId === PRODUCTION_PROJECT_ID) {
      throw new Error(
        'Staging mode cannot use the production project ID ' +
        `(${PRODUCTION_PROJECT_ID}). Configure a separate staging project.`
      );
    }
    return projectId;
  }

  if (mode === 'production') {
    // Production: must use the production project ID exactly
    if (!projectId) {
      throw new Error('Production mode requires VITE_FIREBASE_PROJECT_ID.');
    }
    if (projectId !== PRODUCTION_PROJECT_ID) {
      throw new Error(
        `Production mode requires project ID ${PRODUCTION_PROJECT_ID}, ` +
        `got ${projectId}. Staging or arbitrary project IDs are not allowed.`
      );
    }
    return projectId;
  }

  // Development mode: fail closed if project ID is missing or production
  if (mode === 'development') {
    if (!projectId) {
      throw new Error(
        'Development mode requires VITE_FIREBASE_PROJECT_ID. ' +
        'No silent fallback to production.'
      );
    }
    if (projectId === PRODUCTION_PROJECT_ID) {
      throw new Error(
        'Development mode cannot use the production project ID ' +
        `(${PRODUCTION_PROJECT_ID}). Use a dedicated development or staging project.`
      );
    }
    return projectId;
  }

  // Unknown mode: fail closed
  throw new Error(`Unknown environment mode: ${mode}`);
};

export const validateEnvironment = () => {
  const mode = getEnvironmentMode();
  const isEmulator = isEmulatorMode();
  const isPartial = isPartialEmulatorConfig();
  const isContradictory = isContradictoryEmulatorConfig();

  // Partial emulator config is always invalid
  if (isPartial) {
    return { mode, isEmulator, valid: false, error: 'Incomplete emulator configuration' };
  }

  // Contradictory emulator config is always invalid
  if (isContradictory) {
    return { mode, isEmulator, valid: false, error: 'Contradictory emulator configuration' };
  }

  // In emulator mode, skip strict validation
  if (isEmulator) {
    return { mode, isEmulator, valid: true };
  }

  // In staging mode, enforce staging requirements
  if (mode === 'staging') {
    const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
    if (!projectId) {
      return { mode, isEmulator, valid: false, error: 'Missing staging project ID' };
    }
    if (projectId === PRODUCTION_PROJECT_ID) {
      return { mode, isEmulator, valid: false, error: 'Staging cannot use production project ID' };
    }
    return { mode, isEmulator, valid: true };
  }

  // In production mode, enforce production requirements
  if (mode === 'production') {
    const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
    if (!projectId) {
      return { mode, isEmulator, valid: false, error: 'Missing production project ID' };
    }
    if (projectId !== PRODUCTION_PROJECT_ID) {
      return { mode, isEmulator, valid: false, error: 'Production must use production project ID' };
    }
    return { mode, isEmulator, valid: true };
  }

  // In development mode, require project ID
  if (mode === 'development') {
    const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
    if (!projectId) {
      return { mode, isEmulator, valid: false, error: 'Missing development project ID' };
    }
    return { mode, isEmulator, valid: true };
  }

  return { mode, isEmulator, valid: false, error: `Unknown environment mode: ${mode}` };
};
