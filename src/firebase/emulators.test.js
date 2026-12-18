import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('firebase/auth', () => ({
    connectAuthEmulator: vi.fn(),
}));

import { connectAuthEmulator } from 'firebase/auth';
import {
    resolveEmulatorConfig,
    connectAuthEmulatorIfConfigured,
    __resetAuthEmulatorGuardForTests,
    DEMO_PROJECT_ID,
} from './emulators';

const demoEnv = () => ({
    VITE_DEMO_MODE: 'true',
    VITE_FIREBASE_PROJECT_ID: DEMO_PROJECT_ID,
    VITE_AUTH_EMULATOR_HOST: '127.0.0.1',
    VITE_AUTH_EMULATOR_PORT: '9099',
    VITE_FIRESTORE_EMULATOR_HOST: '127.0.0.1',
    VITE_FIRESTORE_EMULATOR_PORT: '8080',
    VITE_FUNCTIONS_EMULATOR_HOST: 'localhost',
    VITE_FUNCTIONS_EMULATOR_PORT: '5001',
});

afterEach(() => {
    vi.clearAllMocks();
    __resetAuthEmulatorGuardForTests();
});

describe('resolveEmulatorConfig', () => {
    it('accepts a complete demo configuration', () => {
        const config = resolveEmulatorConfig(demoEnv());
        expect(config.demoMode).toBe(true);
        expect(config.projectId).toBe(DEMO_PROJECT_ID);
        expect(config.auth).toEqual({ host: '127.0.0.1', port: 9099 });
        expect(config.firestore).toEqual({ host: '127.0.0.1', port: 8080 });
        expect(config.functions).toEqual({ host: 'localhost', port: 5001 });
    });

    it('requires the exact demo project in demo mode', () => {
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_FIREBASE_PROJECT_ID: undefined }))
            .toThrow(/requires VITE_FIREBASE_PROJECT_ID/);
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_FIREBASE_PROJECT_ID: 'demo-other' }))
            .toThrow(/requires project "demo-dealsonwheels"/);
    });

    it('rejects production and staging project IDs in demo mode', () => {
        for (const id of ['dealsonwheels-92e55', 'dealsonwheels-staging-92e55']) {
            expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_FIREBASE_PROJECT_ID: id }))
                .toThrow(/refuses the real project/i);
        }
    });

    it('requires every emulator host in demo mode', () => {
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_AUTH_EMULATOR_HOST: '' }))
            .toThrow(/Auth/);
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_FIRESTORE_EMULATOR_HOST: '' }))
            .toThrow(/Firestore/);
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_FUNCTIONS_EMULATOR_HOST: '' }))
            .toThrow(/Functions/);
    });

    it('rejects inherited production/staging service endpoints in demo mode', () => {
        expect(() =>
            resolveEmulatorConfig({
                ...demoEnv(),
                VITE_FIREBASE_AUTH_DOMAIN: 'dealsonwheels-92e55.firebaseapp.com',
            })
        ).toThrow(/real project "dealsonwheels-92e55"/);
        expect(() =>
            resolveEmulatorConfig({
                ...demoEnv(),
                VITE_FIREBASE_STORAGE_BUCKET: 'dealsonwheels-staging-92e55.appspot.com',
            })
        ).toThrow(/real project "dealsonwheels-staging-92e55"/);
        // The production project ID itself wins first.
        expect(() =>
            resolveEmulatorConfig({
                ...demoEnv(),
                VITE_FIREBASE_PROJECT_ID: 'dealsonwheels-92e55',
                VITE_FIREBASE_AUTH_DOMAIN: 'dealsonwheels-92e55.firebaseapp.com',
            })
        ).toThrow(/refuses the real project/);
    });

    it('accepts unrelated web endpoints in demo mode', () => {
        expect(() =>
            resolveEmulatorConfig({
                ...demoEnv(),
                VITE_FIREBASE_AUTH_DOMAIN: 'demo-dealsonwheels.firebaseapp.com',
                VITE_FIREBASE_STORAGE_BUCKET: 'demo-dealsonwheels.appspot.com',
            })
        ).not.toThrow();
    });

    it('rejects non-loopback hosts and invalid ports', () => {
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_AUTH_EMULATOR_HOST: 'auth.example.com' }))
            .toThrow(/loopback/);
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_FIRESTORE_EMULATOR_HOST: '10.0.0.5' }))
            .toThrow(/loopback/);
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_FUNCTIONS_EMULATOR_HOST: '127.0.0.1:5001' }))
            .toThrow(/loopback/);
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_AUTH_EMULATOR_PORT: '0' }))
            .toThrow(/port is invalid/);
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_AUTH_EMULATOR_PORT: '70000' }))
            .toThrow(/port is invalid/);
        expect(() => resolveEmulatorConfig({ ...demoEnv(), VITE_AUTH_EMULATOR_PORT: 'abc' }))
            .toThrow(/port is invalid/);
    });

    it('preserves normal (non-demo) behavior when no emulator is configured', () => {
        const config = resolveEmulatorConfig({ VITE_FIREBASE_PROJECT_ID: 'dealsonwheels-92e55' });
        expect(config.demoMode).toBe(false);
        expect(config.auth).toBeNull();
        expect(config.firestore).toBeNull();
        expect(config.functions).toBeNull();
    });

    it('still validates loopback hosts outside demo mode when provided', () => {
        expect(() =>
            resolveEmulatorConfig({ VITE_AUTH_EMULATOR_HOST: 'evil.example.com' })
        ).toThrow(/loopback/);
    });
});

describe('connectAuthEmulatorIfConfigured', () => {
    it('connects once for a valid configuration', async () => {
        const auth = {};
        const config = resolveEmulatorConfig(demoEnv());
        expect(await connectAuthEmulatorIfConfigured(auth, config)).toBe(true);
        expect(connectAuthEmulator).toHaveBeenCalledWith(
            auth,
            'http://127.0.0.1:9099',
            { disableWarnings: true }
        );
        // Exactly once.
        expect(await connectAuthEmulatorIfConfigured(auth, config)).toBe(false);
        expect(connectAuthEmulator).toHaveBeenCalledTimes(1);
    });

    it('does not connect in normal mode without explicit configuration', async () => {
        const config = resolveEmulatorConfig({});
        expect(await connectAuthEmulatorIfConfigured({}, config)).toBe(false);
        expect(connectAuthEmulator).not.toHaveBeenCalled();
    });

    it('rejects a non-loopback Auth host before connecting', async () => {
        const config = { auth: { host: 'evil.example.com', port: 9099 } };
        await expect(connectAuthEmulatorIfConfigured({}, config)).rejects.toThrow(/loopback/);
        expect(connectAuthEmulator).not.toHaveBeenCalled();
    });
});
