import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const appMock = vi.hoisted(() => ({ initializeApp: vi.fn(() => ({ name: 'test-app' })) }));

vi.mock('firebase/app', () => ({
    initializeApp: (...args) => appMock.initializeApp(...args),
}));

const TOUCHED_KEYS = [
    'VITE_DEMO_MODE',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_AUTH_EMULATOR_HOST',
    'VITE_AUTH_EMULATOR_PORT',
    'VITE_FIRESTORE_EMULATOR_HOST',
    'VITE_FIRESTORE_EMULATOR_PORT',
    'VITE_FUNCTIONS_EMULATOR_HOST',
    'VITE_FUNCTIONS_EMULATOR_PORT',
];

let original;

const setDemoEnv = () => {
    import.meta.env.VITE_DEMO_MODE = 'true';
    import.meta.env.VITE_FIREBASE_PROJECT_ID = 'demo-dealsonwheels';
    import.meta.env.VITE_AUTH_EMULATOR_HOST = '127.0.0.1';
    import.meta.env.VITE_AUTH_EMULATOR_PORT = '9099';
    import.meta.env.VITE_FIRESTORE_EMULATOR_HOST = '127.0.0.1';
    import.meta.env.VITE_FIRESTORE_EMULATOR_PORT = '8080';
    import.meta.env.VITE_FUNCTIONS_EMULATOR_HOST = '127.0.0.1';
    import.meta.env.VITE_FUNCTIONS_EMULATOR_PORT = '5001';
};

beforeEach(() => {
    original = Object.fromEntries(TOUCHED_KEYS.map((key) => [key, import.meta.env[key]]));
    vi.resetModules();
    appMock.initializeApp.mockClear();
});

afterEach(() => {
    for (const key of TOUCHED_KEYS) {
        if (original[key] === undefined) delete import.meta.env[key];
        else import.meta.env[key] = original[key];
    }
});

describe('Firebase bootstrap validation', () => {
    it('does not initialize Firebase when demo validation fails', async () => {
        setDemoEnv();
        // Production .env.local value leaking into demo mode.
        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN = 'dealsonwheels-92e55.firebaseapp.com';

        await expect(import('./config.js')).rejects.toThrow(/real project/);
        expect(appMock.initializeApp).not.toHaveBeenCalled();
    });

    it('does not initialize Firebase when demo emulator hosts are missing', async () => {
        setDemoEnv();
        delete import.meta.env.VITE_AUTH_EMULATOR_HOST;

        await expect(import('./config.js')).rejects.toThrow(/Auth/);
        expect(appMock.initializeApp).not.toHaveBeenCalled();
    });

    it('initializes Firebase with a valid demo configuration', async () => {
        setDemoEnv();
        const mod = await import('./config.js');
        expect(mod.app).toEqual({ name: 'test-app' });
        expect(appMock.initializeApp).toHaveBeenCalledTimes(1);
        const config = appMock.initializeApp.mock.calls[0][0];
        expect(config.projectId).toBe('demo-dealsonwheels');
    });

    it('preserves normal-mode initialization', async () => {
        delete import.meta.env.VITE_DEMO_MODE;
        const mod = await import('./config.js');
        expect(mod.app).toEqual({ name: 'test-app' });
        expect(appMock.initializeApp).toHaveBeenCalledTimes(1);
    });
});
