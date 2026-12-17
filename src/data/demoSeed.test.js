import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  resolveDemoConfig,
  seedDemoData,
  assertEmulatorsReachable,
  DEMO_PROJECT_ID,
  FORBIDDEN_PROJECT_IDS,
} from '../../scripts/seed-demo-emulator.mjs';

const validEnv = {
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
};

const validConfig = () => ({
  projectId: DEPLOY_ID,
  firestoreHost: '127.0.0.1:8080',
  authHost: '127.0.0.1:9099',
});
const DEPLOY_ID = 'demo-test';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('demo seed safety', () => {
  it('fails closed without emulator configuration', () => {
    expect(() => resolveDemoConfig({})).toThrow(/Emulator configuration required/i);
    expect(() =>
      resolveDemoConfig({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' })
    ).toThrow(/Emulator configuration required/i);
  });

  it('rejects non-local and malformed emulator hosts', () => {
    const badHosts = [
      'firestore.googleapis.com:443',
      '127.0.0.1.evil.com',
      'localhost@evil.com',
      'http://127.0.0.1:8080',
      '0.0.0.0',
      '127.0.0.1:8080/path',
      ' 127.0.0.1:8080',
    ];
    for (const host of badHosts) {
      expect(
        () => resolveDemoConfig({ ...validEnv, FIRESTORE_EMULATOR_HOST: host }),
        host
      ).toThrow(/local/i);
    }
  });

  it('rejects the production project ID', () => {
    expect(FORBIDDEN_PROJECT_IDS).toContain('dealsonwheels-92e55');
    expect(() =>
      resolveDemoConfig({ ...validEnv, DEMO_PROJECT_ID: 'dealsonwheels-92e55' })
    ).toThrow(/Refusing to seed the real project/i);
  });

  it('rejects the staging project ID', () => {
    expect(() =>
      resolveDemoConfig({
        ...validEnv,
        DEMO_PROJECT_ID: 'dealsonwheels-staging-92e55',
      })
    ).toThrow(/Refusing to seed the real project/i);
  });

  it('rejects project IDs with unexpected characters or format', () => {
    const badIds = [
      'my-project',
      'demo-x/y',
      'demo-x?y',
      'demo-x#y',
      'demo x',
      'Demo-x',
      'demo_x',
      'demo-',
    ];
    for (const id of badIds) {
      expect(
        () => resolveDemoConfig({ ...validEnv, DEMO_PROJECT_ID: id }),
        id
      ).toThrow(/demo project ID/i);
    }
  });

  it('accepts a local emulator with the demo project', () => {
    const config = resolveDemoConfig(validEnv);
    expect(config).toEqual({
      projectId: DEMO_PROJECT_ID,
      firestoreHost: '127.0.0.1:8080',
      authHost: '127.0.0.1:9099',
    });
  });

  it('accepts localhost and an explicit demo- project override', () => {
    const config = resolveDemoConfig({
      FIRESTORE_EMULATOR_HOST: 'localhost:8080',
      FIREBASE_AUTH_EMULATOR_HOST: 'localhost:9099',
      DEMO_PROJECT_ID: 'demo-other',
    });
    expect(config.projectId).toBe('demo-other');
  });

  // --- Direct seedDemoData() invocation (R-04) ---

  it('seedDemoData fails closed without emulator configuration', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(seedDemoData({ projectId: 'demo-test' })).rejects.toThrow(
      /Emulator configuration required/i
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('seedDemoData rejects remote hosts before any request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      seedDemoData({
        projectId: 'demo-test',
        firestoreHost: 'firestore.googleapis.com:443',
        authHost: '127.0.0.1:9099',
      })
    ).rejects.toThrow(/local/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('seedDemoData rejects production/staging/invalid project IDs before any request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    for (const projectId of ['dealsonwheels-92e55', 'dealsonwheels-staging-92e55', 'demo-x/y']) {
      await expect(
        seedDemoData({ projectId, firestoreHost: '127.0.0.1:8080', authHost: '127.0.0.1:9099' })
      ).rejects.toThrow();
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // --- Redirect rejection (R-01) ---

  it('sends redirect: error on every request during a full seed', async () => {
    const calls = [];
    const fetchMock = vi.fn(async (url, init = {}) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('accounts:signUp')) {
        return { ok: true, status: 200, json: async () => ({ localId: 'uid-1' }) };
      }
      return { ok: true, status: 200, json: async () => ({}) };
    });
    vi.stubGlobal('fetch', fetchMock);

    await seedDemoData(validConfig());

    expect(calls.length).toBeGreaterThan(5);
    for (const call of calls) {
      expect(call.init.redirect, call.url).toBe('error');
    }
  });

  it('fails when the emulator root request is redirected', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('unexpected redirect');
    }));
    await expect(assertEmulatorsReachable(validConfig())).rejects.toThrow(
      /not reachable/i
    );
  });

  it('fails when a write request is redirected', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => {
      const value = String(url);
      if (value.endsWith(':8080/') || value.endsWith(':9099/')) {
        return { ok: true, status: 200, json: async () => ({}) };
      }
      if (value.includes('accounts:signUp')) {
        return { ok: true, status: 200, json: async () => ({ localId: 'uid-1' }) };
      }
      throw new TypeError('unexpected redirect');
    }));
    await expect(seedDemoData(validConfig())).rejects.toThrow(/unexpected redirect/i);
  });
});
