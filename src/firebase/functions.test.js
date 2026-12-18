import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'fs';

const mocks = vi.hoisted(() => ({
    instance: { functions: 'shared-instance' },
    connect: vi.fn(),
}));

vi.mock('firebase/functions', () => ({
    getFunctions: vi.fn(() => mocks.instance),
    connectFunctionsEmulator: (...args) => mocks.connect(...args),
}));

vi.mock('./config.js', () => ({ app: {} }));

import {
    functions,
    getAppFunctions,
    ensureFunctionsEmulator,
    __resetFunctionsEmulatorGuardForTests,
    FUNCTIONS_REGION,
} from './functions';
import { getFunctions } from 'firebase/functions';

const loopbackConfig = () => ({
    demoMode: false,
    projectId: null,
    auth: null,
    firestore: null,
    functions: { host: '127.0.0.1', port: 5001 },
});

afterEach(() => {
    vi.clearAllMocks();
    __resetFunctionsEmulatorGuardForTests();
});

describe('shared Functions client', () => {
    it('is a single instance in the existing region', () => {
        expect(FUNCTIONS_REGION).toBe('asia-south1');
        expect(getAppFunctions()).toBe(functions);
        expect(getFunctions).toHaveBeenCalledWith({}, 'asia-south1');
    });

    it('connects to the emulator exactly once', () => {
        const config = loopbackConfig();
        expect(ensureFunctionsEmulator(config)).toBe(true);
        expect(mocks.connect).toHaveBeenCalledWith(functions, '127.0.0.1', 5001);
        expect(ensureFunctionsEmulator(config)).toBe(false);
        expect(mocks.connect).toHaveBeenCalledTimes(1);
    });

    it('does not connect when no emulator is configured', () => {
        expect(ensureFunctionsEmulator({ functions: null })).toBe(false);
        expect(mocks.connect).not.toHaveBeenCalled();
    });

    it('rejects a non-loopback host before connecting', () => {
        expect(() =>
            ensureFunctionsEmulator({ functions: { host: 'evil.example.com', port: 5001 } })
        ).toThrow(/loopback/);
        expect(mocks.connect).not.toHaveBeenCalled();
    });

    it('is the Functions client used by callable consumers', () => {
        const consumers = [
            'src/data/orderService.js',
            'src/pages/AdminOrdersPage.jsx',
            'src/data/guestCartClaim.js',
        ];
        for (const file of consumers) {
            const content = readFileSync(file, 'utf8');
            expect(content, file).toMatch(/firebase\/functions\.js/);
            expect(content, file).not.toMatch(/getFunctions\(/);
        }
    });
});
