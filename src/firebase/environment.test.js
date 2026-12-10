import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { PRODUCTION_PROJECT_ID, isEmulatorMode, isPartialEmulatorConfig, isContradictoryEmulatorConfig, getFirebaseProjectId, validateEnvironment } from './environment.js';

describe('Environment separation', () => {
  const originalEnv = { ...import.meta.env };

  beforeEach(() => {
    // Reset env
    Object.keys(import.meta.env).forEach((k) => {
      if (k.startsWith('VITE_')) delete import.meta.env[k];
    });
  });

  afterEach(() => {
    Object.assign(import.meta.env, originalEnv);
  });

  it('PRODUCTION_PROJECT_ID is dealsonwheels-92e55', () => {
    expect(PRODUCTION_PROJECT_ID).toBe('dealsonwheels-92e55');
  });

  it('isEmulatorMode returns true when both emulator hosts set', () => {
    import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
    import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
    expect(isEmulatorMode()).toBe(true);
  });

  it('isEmulatorMode returns false when no emulator vars', () => {
    expect(isEmulatorMode()).toBe(false);
  });

  it('getFirebaseProjectId returns demo-test in emulator mode', () => {
    import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
    import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'demo-test';
    expect(getFirebaseProjectId()).toBe('demo-test');
  });

  it('getFirebaseProjectId throws in staging mode without project ID', () => {
    import.meta.env.MODE = 'staging';
    expect(() => getFirebaseProjectId()).toThrow(/Staging mode requires/);
  });

  it('getFirebaseProjectId throws in staging mode with production project ID', () => {
    import.meta.env.MODE = 'staging';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'dealsonwheels-92e55';
    expect(() => getFirebaseProjectId()).toThrow(/Staging mode cannot use the production/);
  });

  it('getFirebaseProjectId returns staging project ID in staging mode', () => {
    import.meta.env.MODE = 'staging';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'my-staging-project';
    expect(getFirebaseProjectId()).toBe('my-staging-project');
  });

  it('validateEnvironment returns invalid for missing staging project ID', () => {
    import.meta.env.MODE = 'staging';
    const result = validateEnvironment();
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Missing staging project ID');
  });

  it('validateEnvironment returns invalid for staging with production project ID', () => {
    import.meta.env.MODE = 'staging';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'dealsonwheels-92e55';
    const result = validateEnvironment();
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Staging cannot use production project ID');
  });

  it('validateEnvironment returns valid for staging with proper project ID', () => {
    import.meta.env.MODE = 'staging';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'my-staging-project';
    const result = validateEnvironment();
    expect(result.valid).toBe(true);
  });

  it('getFirebaseProjectId throws in production mode with staging project ID', () => {
    import.meta.env.MODE = 'production';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'my-staging-project';
    expect(() => getFirebaseProjectId()).toThrow(/Production mode requires project ID/);
  });

  it('getFirebaseProjectId throws in production mode with arbitrary project ID', () => {
    import.meta.env.MODE = 'production';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'arbitrary-project';
    expect(() => getFirebaseProjectId()).toThrow(/Production mode requires project ID/);
  });

  it('getFirebaseProjectId returns production project ID in production mode', () => {
    import.meta.env.MODE = 'production';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'dealsonwheels-92e55';
    expect(getFirebaseProjectId()).toBe('dealsonwheels-92e55');
  });

  it('getFirebaseProjectId throws in development mode without project ID', () => {
    import.meta.env.MODE = 'development';
    expect(() => getFirebaseProjectId()).toThrow(/Development mode requires/);
  });

  it('getFirebaseProjectId returns project ID in development mode', () => {
    import.meta.env.MODE = 'development';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'dev-project';
    expect(getFirebaseProjectId()).toBe('dev-project');
  });

  it('validateEnvironment returns invalid for production with wrong project ID', () => {
    import.meta.env.MODE = 'production';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'wrong-project';
    const result = validateEnvironment();
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Production must use production project ID');
  });

  it('validateEnvironment returns invalid for development without project ID', () => {
    import.meta.env.MODE = 'development';
    const result = validateEnvironment();
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Missing development project ID');
  });

  it('getFirebaseProjectId throws in development mode with production project ID', () => {
    import.meta.env.MODE = 'development';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'dealsonwheels-92e55';
    expect(() => getFirebaseProjectId()).toThrow(/Development mode cannot use the production/);
  });

  it('isPartialEmulatorConfig returns true when only firestore host set', () => {
    import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
    expect(isPartialEmulatorConfig()).toBe(true);
  });

  it('isPartialEmulatorConfig returns true when only functions host set', () => {
    import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
    expect(isPartialEmulatorConfig()).toBe(true);
  });

  it('isPartialEmulatorConfig returns false when both hosts set', () => {
    import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
    import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
    expect(isPartialEmulatorConfig()).toBe(false);
  });

  it('getFirebaseProjectId throws on partial emulator config', () => {
    import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
    expect(() => getFirebaseProjectId()).toThrow(/Incomplete emulator configuration/);
  });

  it('validateEnvironment returns invalid for partial emulator config', () => {
    import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
    const result = validateEnvironment();
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Incomplete emulator configuration');
  });

  it('isContradictoryEmulatorConfig returns false in normal mode', () => {
    expect(isContradictoryEmulatorConfig()).toBe(false);
  });

  it('isEmulatorMode returns false when flag enabled but hosts missing', () => {
    import.meta.env.VITE_USE_FIRESTORE_EMULATOR = 'true';
    expect(isEmulatorMode()).toBe(false);
  });

  it('isPartialEmulatorConfig returns true when flag enabled but hosts missing', () => {
    import.meta.env.VITE_USE_FIRESTORE_EMULATOR = 'true';
    expect(isPartialEmulatorConfig()).toBe(true);
  });

  it('getFirebaseProjectId throws when flag enabled but hosts missing', () => {
    import.meta.env.VITE_USE_FIRESTORE_EMULATOR = 'true';
    expect(() => getFirebaseProjectId()).toThrow(/Incomplete emulator configuration/);
  });

  it('isEmulatorMode returns true when both hosts set regardless of flag', () => {
    import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
    import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
    expect(isEmulatorMode()).toBe(true);
  });
});
