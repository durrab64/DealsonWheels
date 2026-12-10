/**
 * Firestore instance initialization (lazy).
 *
 * The Firestore client is created on first use, never at module import time.
 * This keeps the module safe to import from the provider composition layer in
 * test environments, where `firebase/app` may be mocked.
 *
 * When VITE_FIRESTORE_EMULATOR_HOST (or VITE_USE_FIRESTORE_EMULATOR) is set,
 * the client is connected to the local Firestore Emulator. In production the
 * client connects to the provisioned Firestore project. Security Rules must
 * be deployed (CP5.3) before this module is exercised against production.
 */

let dbPromise = null;

export const getFirestoreDb = async () => {
    if (!dbPromise) {
        dbPromise = (async () => {
            const [{ getFirestore, connectFirestoreEmulator }, { app }] =
                await Promise.all([
                    import('firebase/firestore'),
                    import('./config.js'),
                ]);

            const db = getFirestore(app);

            const emulatorHost = import.meta.env.VITE_FIRESTORE_EMULATOR_HOST;
            const useEmulatorFlag =
                import.meta.env.VITE_USE_FIRESTORE_EMULATOR === 'true';

            if (emulatorHost) {
                const port = Number(
                    import.meta.env.VITE_FIRESTORE_EMULATOR_PORT
                );
                connectFirestoreEmulator(
                    db,
                    emulatorHost,
                    Number.isFinite(port) && port > 0 ? port : 8080
                );
            } else if (useEmulatorFlag) {
                connectFirestoreEmulator(db, 'localhost', 8080);
            }

            return db;
        })();
        // Do not cache a failed initialization; allow a later retry.
        dbPromise.catch(() => {
            dbPromise = null;
        });
    }
    return dbPromise;
};

export { getFirestoreDb as getDb };
