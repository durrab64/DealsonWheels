/**
 * Explicit demo/emulator configuration (P3-CP13.1).
 *
 * One resolver validates the environment for both the app bootstrap and the
 * shared Functions client. It fails closed with a readable message.
 *
 * Demo mode is enabled ONLY by VITE_DEMO_MODE === 'true'. In demo mode:
 * - the project ID must be exactly `demo-dealsonwheels` (production/staging
 *   IDs are rejected explicitly),
 * - Auth, Firestore and Functions emulator hosts are required,
 * - every host must be loopback and every port valid.
 *
 * Outside demo mode, existing behavior is preserved: emulator hosts are used
 * only when explicitly provided, and only loopback hosts are accepted.
 */

export const DEMO_PROJECT_ID = 'demo-dealsonwheels';
export const FORBIDDEN_PROJECT_IDS = [
    'dealsonwheels-92e55',
    'dealsonwheels-staging-92e55',
];

const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost'];

export const isLoopbackHost = (host) =>
    typeof host === 'string' && LOOPBACK_HOSTS.includes(host);

/**
 * Validate an already-resolved emulator descriptor (host loopback, valid
 * port). Used by every connection helper so an explicitly supplied config
 * cannot bypass the safety checks.
 */
export const assertEmulatorDescriptor = (emulator, label) => {
    if (!emulator) return;
    if (!isLoopbackHost(emulator.host)) {
        throw new Error(
            `${label} emulator host must be loopback (127.0.0.1 or localhost); received "${emulator.host}".`
        );
    }
    if (
        !Number.isInteger(emulator.port) ||
        emulator.port < 1 ||
        emulator.port > 65535
    ) {
        throw new Error(`${label} emulator port is invalid: "${emulator.port}".`);
    }
};

const parseEmulator = (host, port, label, defaultPort) => {
    if (host === undefined || host === null || host === '') return null;
    if (!isLoopbackHost(host)) {
        throw new Error(
            `${label} emulator host must be loopback (127.0.0.1 or localhost); received "${host}".`
        );
    }
    const portNumber =
        port === undefined || port === null || port === ''
            ? defaultPort
            : Number(port);
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
        throw new Error(`${label} emulator port is invalid: "${port}".`);
    }
    return { host, port: portNumber };
};

/**
 * Validate and resolve the emulator configuration.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {{
 *   demoMode: boolean,
 *   projectId: string | null,
 *   auth: { host: string, port: number } | null,
 *   firestore: { host: string, port: number } | null,
 *   functions: { host: string, port: number } | null,
 * }}
 */
export const resolveEmulatorConfig = (env = {}) => {
    const demoMode = env.VITE_DEMO_MODE === 'true';
    const projectId = env.VITE_FIREBASE_PROJECT_ID || null;

    if (demoMode) {
        if (!projectId) {
            throw new Error('Demo mode requires VITE_FIREBASE_PROJECT_ID=demo-dealsonwheels.');
        }
        if (FORBIDDEN_PROJECT_IDS.includes(projectId)) {
            throw new Error(
                `Demo mode refuses the real project "${projectId}". Use "${DEMO_PROJECT_ID}".`
            );
        }
        if (projectId !== DEMO_PROJECT_ID) {
            throw new Error(
                `Demo mode requires project "${DEMO_PROJECT_ID}"; received "${projectId}".`
            );
        }

        // Reject inherited production/staging service endpoints (typically
        // from .env.local) before any Firebase service is initialized.
        const endpointFields = [
            ['VITE_FIREBASE_AUTH_DOMAIN', env.VITE_FIREBASE_AUTH_DOMAIN],
            ['VITE_FIREBASE_STORAGE_BUCKET', env.VITE_FIREBASE_STORAGE_BUCKET],
        ];
        for (const [name, value] of endpointFields) {
            if (!value) continue;
            const contaminated = FORBIDDEN_PROJECT_IDS.find((id) =>
                String(value).toLowerCase().includes(id.toLowerCase())
            );
            if (contaminated) {
                throw new Error(
                    `Demo mode refuses ${name} "${value}" from the real project "${contaminated}".`
                );
            }
        }
    }

    const auth = parseEmulator(
        env.VITE_AUTH_EMULATOR_HOST,
        env.VITE_AUTH_EMULATOR_PORT,
        'Auth',
        9099
    );
    const firestore = parseEmulator(
        env.VITE_FIRESTORE_EMULATOR_HOST,
        env.VITE_FIRESTORE_EMULATOR_PORT,
        'Firestore',
        8080
    );
    const functions = parseEmulator(
        env.VITE_FUNCTIONS_EMULATOR_HOST,
        env.VITE_FUNCTIONS_EMULATOR_PORT,
        'Functions',
        5001
    );

    if (demoMode) {
        const missing = [
            ['Auth', auth],
            ['Firestore', firestore],
            ['Functions', functions],
        ]
            .filter(([, value]) => !value)
            .map(([label]) => label);
        if (missing.length > 0) {
            throw new Error(
                `Demo mode requires loopback emulator hosts for: ${missing.join(', ')}.`
            );
        }
    }

    return { demoMode, projectId, auth, firestore, functions };
};

// Module-level guard: Auth can be connected to an emulator exactly once.
let authEmulatorConnected = false;

/**
 * Connect the given Auth instance to the configured emulator (once).
 *
 * @param {object} auth Firebase Auth instance
 * @param {ReturnType<typeof resolveEmulatorConfig>} [config]
 * @returns {boolean} whether a connection was made by this call
 */
export const connectAuthEmulatorIfConfigured = async (
    auth,
    config = resolveEmulatorConfig(import.meta.env)
) => {
    if (authEmulatorConnected || !config?.auth || !auth) return false;
    assertEmulatorDescriptor(config.auth, 'Auth');
    // Lazy import keeps this module free of a hard Auth dependency.
    const { connectAuthEmulator } = await import('firebase/auth');
    if (authEmulatorConnected || !config.auth) return false;
    connectAuthEmulator(auth, `http://${config.auth.host}:${config.auth.port}`, {
        disableWarnings: true,
    });
    authEmulatorConnected = true;
    return true;
};

// Test helper: reset the once-guard between tests.
export const __resetAuthEmulatorGuardForTests = () => {
    authEmulatorConnected = false;
};
