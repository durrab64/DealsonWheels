/**
 * Shared Firebase Functions client (P3-CP13.1).
 *
 * Every callable consumer (checkout, order lifecycle, cancellation, COD,
 * admin operations, guest-cart claims) uses this single instance for the
 * `asia-south1` region, so the emulator connection is made at most once.
 */

import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';
import { app } from './config.js';
import { resolveEmulatorConfig, assertEmulatorDescriptor } from './emulators.js';

export const FUNCTIONS_REGION = 'asia-south1';

export const functions = getFunctions(app, FUNCTIONS_REGION);

let functionsEmulatorConnected = false;

/**
 * Connect the shared Functions instance to the configured emulator (once).
 * Loopback validation happens in `resolveEmulatorConfig`.
 *
 * @param {ReturnType<typeof resolveEmulatorConfig>} [config]
 * @returns {boolean} whether a connection was made by this call
 */
export const ensureFunctionsEmulator = (
    config = resolveEmulatorConfig(import.meta.env)
) => {
    if (functionsEmulatorConnected || !config.functions) return false;
    assertEmulatorDescriptor(config.functions, 'Functions');
    connectFunctionsEmulator(
        functions,
        config.functions.host,
        config.functions.port
    );
    functionsEmulatorConnected = true;
    return true;
};

/** @returns {object} the shared Functions instance */
export const getAppFunctions = () => functions;

// Test helper: reset the once-guard between tests.
export const __resetFunctionsEmulatorGuardForTests = () => {
    functionsEmulatorConnected = false;
};
