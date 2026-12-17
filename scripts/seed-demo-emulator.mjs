#!/usr/bin/env node
/**
 * Local emulator demo seed (P3-CP12.2 / DR-04).
 *
 * Populates a LOCAL Firebase emulator with clearly synthetic demo data:
 * managed catalog products, an active demo delivery configuration, a demo
 * admin (with the admin claim) and a demo customer, plus a few synthetic
 * orders in useful lifecycle states.
 *
 * SAFETY (P3-CP12.2.2 hardening)
 * - Every network helper receives an already-validated configuration object;
 *   nothing reads process.env after validation.
 * - `seedDemoData()` re-validates the configuration itself (hosts must be
 *   loopback, the project ID must match /^demo-[a-z0-9-]+$/, and production
 *   and staging IDs are rejected) before any request.
 * - Every fetch uses `redirect: 'error'`, so a redirect can never forward a
 *   token or write payload to another endpoint.
 * - Emulator reachability is verified before writes.
 * - Uses the emulator-only `Bearer owner` REST credential - no service
 *   account keys, no secrets, no real Firebase project.
 * - Fixed document IDs make repeated runs idempotent (overwrite, no
 *   duplicates) and there are no delete operations.
 *
 * USAGE
 *   npx firebase emulators:start --only firestore,auth,functions --project demo-dealsonwheels
 *   $env:FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080"
 *   $env:FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099"
 *   npm run seed:demo
 */

import { pathToFileURL } from 'node:url';

export const DEMO_PROJECT_ID = 'demo-dealsonwheels';
export const FORBIDDEN_PROJECT_IDS = ['dealsonwheels-92e55', 'dealsonwheels-staging-92e55'];
export const PROJECT_ID_PATTERN = /^demo-[a-z0-9-]+$/;

export const DEMO_ADMIN = {
    email: 'demo-admin@dealsonwheels.test',
    password: 'DemoPassw0rd!',
};
export const DEMO_CUSTOMER = {
    email: 'demo-customer@dealsonwheels.test',
    password: 'DemoPassw0rd!',
};

/** Synthetic demo fee in paisa (Rs 123.45) - not a business price. */
export const DEMO_DELIVERY_FEE_MINOR = 12345;
export const DEMO_CITY = 'Demo City';
export const DEMO_AREA = 'Demo Area';

const isLocalHost = (host) =>
    typeof host === 'string' && /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host);

/**
 * Resolve and validate the demo configuration. Fails closed.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {{ projectId: string, firestoreHost: string, authHost: string }}
 */
export const resolveDemoConfig = (env = {}) => {
    const firestoreHost = env.FIRESTORE_EMULATOR_HOST;
    const authHost = env.FIREBASE_AUTH_EMULATOR_HOST;

    if (!firestoreHost || !authHost) {
        throw new Error(
            'Emulator configuration required: set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST. Refusing to run against live Firebase.'
        );
    }
    if (!isLocalHost(firestoreHost) || !isLocalHost(authHost)) {
        throw new Error(
            `Emulator hosts must be local (got ${firestoreHost} / ${authHost}). Refusing to run.`
        );
    }

    const projectId = env.DEMO_PROJECT_ID || DEMO_PROJECT_ID;
    if (FORBIDDEN_PROJECT_IDS.includes(projectId)) {
        throw new Error(`Refusing to seed the real project "${projectId}".`);
    }
    if (!PROJECT_ID_PATTERN.test(projectId)) {
        throw new Error(
            `Project "${projectId}" is not a valid demo project ID (must match ${PROJECT_ID_PATTERN}).`
        );
    }

    return { projectId, firestoreHost, authHost };
};

/**
 * Re-validate a configuration object before any request. Used by every entry
 * point, including a direct `seedDemoData()` call.
 *
 * @param {{ projectId: string, firestoreHost: string, authHost: string }} config
 * @returns {{ projectId: string, firestoreHost: string, authHost: string }}
 */
export const assertValidatedConfig = (config) => {
    if (!config || typeof config !== 'object') {
        throw new Error('A validated emulator configuration is required.');
    }
    return resolveDemoConfig({
        FIRESTORE_EMULATOR_HOST: config.firestoreHost,
        FIREBASE_AUTH_EMULATOR_HOST: config.authHost,
        DEMO_PROJECT_ID: config.projectId,
    });
};

const fetchEmulator = (url) =>
    fetch(url, { redirect: 'error' }).catch((error) => {
        throw new Error(`Emulator request failed (redirects are rejected): ${error.message}`);
    });

/**
 * Verify both emulators respond before any write. Redirects are rejected.
 *
 * @param {{ firestoreHost: string, authHost: string }} config
 */
export const assertEmulatorsReachable = async ({ firestoreHost, authHost }) => {
    const firestore = await fetchEmulator(`http://${firestoreHost}/`).catch(() => null);
    if (!firestore || !firestore.ok) {
        throw new Error(`Firestore emulator is not reachable at ${firestoreHost}.`);
    }
    const auth = await fetchEmulator(`http://${authHost}/`).catch(() => null);
    if (!auth || auth.status >= 500) {
        throw new Error(`Auth emulator is not reachable at ${authHost}.`);
    }
};

const encodeValue = (value) => {
    if (value === null) return { nullValue: null };
    if (typeof value === 'string') return { stringValue: value };
    if (typeof value === 'boolean') return { booleanValue: value };
    if (typeof value === 'number') {
        if (!Number.isSafeInteger(value)) {
            throw new Error(`Demo seed supports only integer numbers (got ${value}).`);
        }
        return { integerValue: String(value) };
    }
    if (value instanceof Date) return { timestampValue: value.toISOString() };
    if (Array.isArray(value)) {
        return { arrayValue: { values: value.map(encodeValue) } };
    }
    if (typeof value === 'object') {
        return { mapValue: { fields: encodeDocument(value) } };
    }
    throw new Error(`Unsupported demo value: ${String(value)}`);
};

const encodeDocument = (data) =>
    Object.fromEntries(
        Object.entries(data)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, encodeValue(value)])
    );

const firestoreBase = ({ firestoreHost, projectId }) =>
    `http://${firestoreHost}/v1/projects/${projectId}/databases/(default)/documents`;

const writeDocument = async (config, path, data) => {
    const res = await fetch(`${firestoreBase(config)}/${path}`, {
        method: 'PATCH',
        redirect: 'error',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer owner', // emulator-only credential
        },
        body: JSON.stringify({ fields: encodeDocument(data) }),
    });
    if (!res.ok) {
        throw new Error(`Firestore emulator write failed for ${path}: ${res.status}`);
    }
};

const listDocuments = async (config, collectionPath) => {
    const res = await fetch(`${firestoreBase(config)}/${collectionPath}`, {
        redirect: 'error',
        headers: { Authorization: 'Bearer owner' },
    });
    if (!res.ok) return [];
    const json = await res.json();
    return json.documents || [];
};

const authBase = ({ authHost }) =>
    `http://${authHost}/identitytoolkit.googleapis.com/v1`;

/** Create the demo user (or sign in if it already exists) and return its UID. */
const ensureDemoUser = async (config, { email, password }) => {
    const signUp = await fetch(`${authBase(config)}/accounts:signUp?key=demo-key`, {
        method: 'POST',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const signUpData = await signUp.json();
    if (signUp.ok) return signUpData.localId;

    if (signUpData?.error?.message === 'EMAIL_EXISTS') {
        const signIn = await fetch(
            `${authBase(config)}/accounts:signInWithPassword?key=demo-key`,
            {
                method: 'POST',
                redirect: 'error',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password, returnSecureToken: true }),
            }
        );
        const signInData = await signIn.json();
        if (!signIn.ok) {
            throw new Error(`Cannot sign in demo user ${email}: ${signInData?.error?.message}`);
        }
        return signInData.localId;
    }
    throw new Error(`Cannot create demo user ${email}: ${signUpData?.error?.message}`);
};

/** Set admin claim through the emulator-only owner credential. */
const setAdminClaim = async (config, localId) => {
    const res = await fetch(`${authBase(config)}/accounts:update?key=demo-key`, {
        method: 'POST',
        redirect: 'error',
        headers: {
            'Content-Type': 'application/json',
            Authorization: 'Bearer owner', // emulator-only credential
        },
        body: JSON.stringify({
            localId,
            customAttributes: JSON.stringify({ admin: true }),
        }),
    });
    if (!res.ok) throw new Error(`Failed to set demo admin claim: ${res.status}`);
};

const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

const demoProduct = (index, overrides) => ({
    id: `demo-product-${index}`,
    name: `Demo Product ${index}`,
    description: `Synthetic demo catalog item ${index} (not a real product).`,
    categoryId: 'exterior',
    childId: 'wheels',
    image: '',
    currency: 'PKR',
    originalPriceMinor: 20000 + index * 1000,
    priceMinor: 15000 + index * 1000,
    discountPercent: 0,
    rating: null,
    reviewCount: null,
    createdAt: daysAgo(30),
    updatedAt: daysAgo(1),
    ...overrides,
});

const demoSaleItem = {
    productId: 'parts-wheels-forged-alloy-wheels-18',
    productName: 'Forged Alloy Wheels 18"',
    quantity: 2,
    unitPriceMinor: 29999,
    currency: 'PKR',
    lineTotalMinor: 59998,
};

const demoOrderBase = (customerUid, id, overrides) => ({
    orderId: id,
    customerUid,
    createdAt: daysAgo(3),
    updatedAt: daysAgo(1),
    paymentMethod: 'cod',
    currency: 'PKR',
    subtotalMinor: 59998,
    deliveryFeeMinor: DEMO_DELIVERY_FEE_MINOR,
    totalMinor: 59998 + DEMO_DELIVERY_FEE_MINOR,
    items: [demoSaleItem],
    delivery: {
        recipientName: 'Demo Customer',
        phone: '03000000000',
        city: DEMO_CITY,
        area: DEMO_AREA,
        address: '12 Demo Street, Demo Area',
        instructions: '',
    },
    idempotencyKey: `demo-${id}`,
    ...overrides,
});

const demoOrders = (customerUid) => [
    {
        id: 'demo-order-pending',
        data: demoOrderBase(customerUid, 'DEMO-PENDING-1', {
            status: 'pending',
            paymentStatus: 'unpaid',
            statusHistory: [
                { status: 'pending', at: daysAgo(3), by: 'system' },
            ],
        }),
    },
    {
        id: 'demo-order-delivered',
        data: demoOrderBase(customerUid, 'DEMO-DELIVERED-1', {
            status: 'delivered',
            paymentStatus: 'unpaid',
            deliveredAt: daysAgo(1),
            statusHistory: [
                { status: 'pending', at: daysAgo(6), by: 'system' },
                { status: 'confirmed', fromStatus: 'pending', at: daysAgo(5), by: 'demo-admin', actorRole: 'admin' },
                { status: 'processing', fromStatus: 'confirmed', at: daysAgo(4), by: 'demo-admin', actorRole: 'admin' },
                { status: 'shipped', fromStatus: 'processing', at: daysAgo(3), by: 'demo-admin', actorRole: 'admin' },
                { status: 'out_for_delivery', fromStatus: 'shipped', at: daysAgo(2), by: 'demo-admin', actorRole: 'admin' },
                { status: 'delivered', fromStatus: 'out_for_delivery', at: daysAgo(1), by: 'demo-admin', actorRole: 'admin' },
            ],
        }),
    },
    {
        id: 'demo-order-completed',
        data: demoOrderBase(customerUid, 'DEMO-COMPLETED-1', {
            status: 'completed',
            paymentStatus: 'collected',
            paymentCollectedAmountMinor: 59998 + DEMO_DELIVERY_FEE_MINOR,
            paymentCollectedAt: daysAgo(1),
            paymentCollectedBy: 'demo-admin',
            deliveredAt: daysAgo(2),
            completedAt: daysAgo(1),
            statusHistory: [
                { status: 'pending', at: daysAgo(8), by: 'system' },
                { status: 'delivered', fromStatus: 'out_for_delivery', at: daysAgo(2), by: 'demo-admin', actorRole: 'admin' },
                { status: 'completed', fromStatus: 'delivered', at: daysAgo(1), by: 'demo-admin', actorRole: 'admin' },
            ],
        }),
    },
];

/**
 * Write the demo data. Deterministic: fixed IDs are overwritten, never
 * duplicated, and nothing is deleted.
 *
 * The configuration is re-validated here, so a direct call is as safe as the
 * CLI: missing/remote hosts or invalid project IDs throw before any request.
 *
 * @param {{ projectId: string, firestoreHost: string, authHost: string }} config
 * @returns {Promise<{ projectId: string, adminUid: string, customerUid: string }>}
 */
export const seedDemoData = async (config) => {
    const safeConfig = assertValidatedConfig(config);
    await assertEmulatorsReachable(safeConfig);

    const adminUid = await ensureDemoUser(safeConfig, DEMO_ADMIN);
    await setAdminClaim(safeConfig, adminUid);
    const customerUid = await ensureDemoUser(safeConfig, DEMO_CUSTOMER);

    // Managed catalog products (synthetic).
    await writeDocument(safeConfig, 'products/demo-product-1', demoProduct(1));
    await writeDocument(safeConfig, 'products/demo-product-2', demoProduct(2, { image: '/images/wheels/chrome_racing_rim_black.png' }));

    // Demo-only active delivery configuration.
    await writeDocument(safeConfig, 'settings/delivery', {
        schema: 'dealsonwheels.delivery-config',
        version: 1,
        active: true,
        currency: 'PKR',
        feeMinor: DEMO_DELIVERY_FEE_MINOR,
        coverage: {
            mode: 'allowlist',
            cities: [{ city: DEMO_CITY, areas: [DEMO_AREA] }],
        },
        updatedAt: new Date(),
        updatedBy: adminUid,
    });

    // Synthetic orders with fixed IDs.
    for (const order of demoOrders(customerUid)) {
        await writeDocument(safeConfig, `orders/${order.id}`, order.data);
    }

    return { projectId: safeConfig.projectId, adminUid, customerUid };
};

const main = async () => {
    const config = resolveDemoConfig(process.env);
    const result = await seedDemoData(config);

    const products = await listDocuments(config, 'products');
    const orders = await listDocuments(config, 'orders');
    console.log(`Seeded demo data in ${result.projectId}`);
    console.log(`  admin UID:    ${result.adminUid} (${DEMO_ADMIN.email})`);
    console.log(`  customer UID: ${result.customerUid} (${DEMO_CUSTOMER.email})`);
    console.log(`  products:     ${products.length}`);
    console.log(`  orders:       ${orders.length}`);
    console.log('All data is synthetic and exists only in the local emulators.');
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main().catch((error) => {
        console.error(`Demo seed aborted: ${error.message}`);
        process.exit(1);
    });
}
