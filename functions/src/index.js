/**
 * Trusted guest-to-customer cart migration authority (CP5.4 / CP5.4.1).
 *
 * Security model:
 * - The client NEVER supplies ownership, source UID, or cart items. Only a
 *   one-time claim capability token (`claimId.secret`) created here is
 *   accepted, and cart contents are always read server-side via the Admin SDK.
 * - Claims are created ONLY by an authenticated ANONYMOUS session (the guest
 *   itself) and bind the anonymous UID server-side at creation time.
 * - The secret is stored only as a SHA-256 hash; the raw token is never
 *   persisted and never appears in audit records.
 * - Claims expire (short-lived, CP5-M2) and are single-use.
 * - At most ONE live claim may exist per anonymous UID. Claim creation is
 *   serialized through a deterministic per-anonymous-UID lock document
 *   (`guestCartClaimLocks/{anonUid}`) inside an Admin SDK transaction, so
 *   simultaneous requests cannot mint two live capabilities.
 * - Migration executes in one Admin SDK transaction: EVERY cart read
 *   (metadata + item documents) happens inside that transaction before any
 *   write. The customer cart metadata document is the serialization point, the
 *   same pattern as the CP5.2B whole-cart save, so a concurrent provider save
 *   makes the migration retry with fresh reads instead of overwriting blindly.
 *   Customer cart writes, claim single-use flip, guest cart cleanup, lock
 *   update and audit metadata all commit atomically, so guest data is only
 *   cleaned up when the migration itself succeeded.
 * - The transaction write count is computed before any write and compared to
 *   a conservative ceiling below Firestore's production 500-write limit. An
 *   oversized cart is rejected up front; nothing is truncated or partially
 *   migrated.
 * - Retries are idempotent: a repeated confirm by the SAME customer UID
 *   returns the stored result; a different UID is refused.
 * - Explicit customer confirmation: a migration preview session must exist
 *   (bound to claimId + customer UID + a server-issued confirmationId) before
 *   confirm is accepted. No merge ever happens merely because authentication
 *   succeeded.
 */

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const crypto = require('crypto');
const { mergeCartLines, toMetaDoc } = require('./mergeCart.js');

admin.initializeApp();
const db = admin.firestore();

const CLAIMS_COL = 'guestCartClaims';
const CLAIM_LOCKS_COL = 'guestCartClaimLocks';
const SESSIONS_COL = 'guestCartMigrationSessions';
const MIGRATIONS_COL = 'guestCartMigrations';

const CLAIM_TTL_MS = 15 * 60 * 1000; // short-lived capability (CP5-M2)
const SESSION_TTL_MS = 10 * 60 * 1000;

// Conservative ceiling below Firestore's production limit of 500 writes per
// transaction. Headroom covers SDK bookkeeping and keeps retries bounded.
const MAX_TX_WRITES = 450;

// Firestore's production transaction limits are: 500 writes per transaction,
// a 10 MiB maximum request size, and transaction time/idle bounds. There is no
// service-level combined read/write document cap. The combined document-access
// guard below is an application-level safety ceiling: the migration reads
// roughly one document per document it writes plus fixed claim/session/metadata
// reads, so total document accesses scale with cart size. Checking it up front
// lets an oversized cart fail fast with a clear, actionable error instead of
// failing deep inside the transaction with an opaque internal error.
const MAX_TX_DOC_ACCESSES = 480;

/**
 * Count the writes a migration transaction will perform:
 *   merged customer item sets + guest item deletes + customer item deletes
 *   (customer lines whose doc id differs from their merged id) +
 *   customer metadata + claim update + guest metadata delete +
 *   claim lock + audit record.
 */
const countMigrationWrites = ({ mergedItemCount, guestItemCount, customerItemCount }) =>
    mergedItemCount + guestItemCount + customerItemCount + 5;

/**
 * Upper bound on the documents the migration transaction reads: claim,
 * confirmation session, claim lock, customer/guest metadata documents and the
 * two item-collection queries (one read per returned item document).
 */
const countMigrationReads = ({ guestItemCount, customerItemCount }) =>
    guestItemCount + customerItemCount + 7;

const assertTransactionBudget = ({ writeCount, readCount }) => {
    const docAccessCount = writeCount + readCount;
    if (
        writeCount > MAX_TX_WRITES ||
        docAccessCount > MAX_TX_DOC_ACCESSES
    ) {
        throw new HttpsError('resource-exhausted', 'migration-too-large', {
            writeCount,
            writeLimit: MAX_TX_WRITES,
            docAccessCount,
            docAccessLimit: MAX_TX_DOC_ACCESSES,
        });
    }
};

const hashSecret = (secret) =>
    crypto.createHash('sha256').update(String(secret)).digest('hex');

const hashJson = (value) =>
    crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');

const parseClaimToken = (token) => {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [claimId, secret] = parts;
    if (!/^[A-Za-z0-9_-]{8,}$/.test(claimId)) return null;
    if (!/^[A-Za-z0-9_-]{20,}$/.test(secret)) return null;
    return { claimId, secret };
};

const requireAuth = (request) => {
    if (!request.auth || !request.auth.uid) {
        throw new HttpsError('unauthenticated', 'Sign-in required.');
    }
    return request.auth;
};

const requireValidClaim = async (claimId, secret) => {
    const claimSnap = await db.collection(CLAIMS_COL).doc(claimId).get();
    if (!claimSnap.exists) {
        throw new HttpsError('not-found', 'invalid-claim');
    }
    const claim = claimSnap.data();
    if (claim.secretHash !== hashSecret(secret)) {
        throw new HttpsError('permission-denied', 'invalid-claim');
    }
    return claim;
};

const requirePendingClaim = (claim) => {
    if (claim.status !== 'pending') {
        throw new HttpsError('failed-precondition', 'claim-unavailable');
    }
    if (typeof claim.expiresAt !== 'number' || Date.now() > claim.expiresAt) {
        throw new HttpsError('failed-precondition', 'claim-expired');
    }
};

/**
 * Read item documents and preserve the Firestore document ID as `id`. The
 * whole-cart provider stores catalog lines under their stable product ID and
 * legacy lines under their original legacy ID, so losing the document ID
 * would make legacy lines look unidentified and could duplicate them.
 */
const readCartItems = async (uid) => {
    const snap = await db.collection('carts').doc(uid).collection('items').get();
    return snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }));
};

const snapshotItems = (snap) =>
    snap.docs.map((doc) => ({ ...doc.data(), id: doc.id }));

/**
 * Callable: create a one-time guest cart claim capability.
 *
 * Caller must be an authenticated ANONYMOUS session. The anonymous UID is
 * taken from the verified auth token, never from request data. The guest cart
 * is read server-side from Firestore.
 */
exports.createGuestCartClaim = onCall({ region: 'asia-south1' }, async (request) => {
    const auth = requireAuth(request);

    const signInProvider =
        auth.token && auth.token.firebase && auth.token.firebase.sign_in_provider;
    if (signInProvider !== 'anonymous') {
        throw new HttpsError(
            'failed-precondition',
            'claims-require-anonymous-session'
        );
    }

    const anonUid = auth.uid;
    const guestItems = await readCartItems(anonUid);
    if (guestItems.length === 0) {
        throw new HttpsError('failed-precondition', 'no-persisted-guest-cart');
    }

    const claimId = crypto.randomBytes(16).toString('base64url');
    const secret = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    const expiresAt = now + CLAIM_TTL_MS;

    const claimRef = db.collection(CLAIMS_COL).doc(claimId);
    const lockRef = db.collection(CLAIM_LOCKS_COL).doc(anonUid);

    // Atomic claim creation. Concurrent claim requests for the same anonymous
    // UID serialize on the deterministic lock document: the winner writes the
    // lock + claim together, and every loser retries, observes the unexpired
    // pending lock, and is refused with `claim-already-pending`.
    await db.runTransaction(async (tx) => {
        const lockSnap = await tx.get(lockRef);
        if (lockSnap.exists) {
            const lock = lockSnap.data();
            if (
                lock.status === 'pending' &&
                typeof lock.expiresAt === 'number' &&
                now <= lock.expiresAt
            ) {
                throw new HttpsError(
                    'failed-precondition',
                    'claim-already-pending'
                );
            }
        }

        tx.set(claimRef, {
            schema: 'dealsonwheels.guest-cart-claim',
            version: 1,
            status: 'pending',
            anonUid,
            guestItemCount: guestItems.length,
            secretHash: hashSecret(secret),
            createdAt: now,
            expiresAt,
            usedBy: null,
            usedAt: null,
            lastResult: null,
        });

        tx.set(lockRef, {
            schema: 'dealsonwheels.guest-cart-claim-lock',
            version: 1,
            anonUid,
            claimId,
            status: 'pending',
            createdAt: now,
            expiresAt,
            updatedAt: now,
        });
    });

    // The raw secret is returned exactly once and never stored server-side.
    // An existing claim's secret is never re-exposed: only its hash exists.
    return {
        claimToken: `${claimId}.${secret}`,
        guestItemCount: guestItems.length,
        expiresAt,
    };
});

/**
 * Callable: compute the migration preview and open a confirmation session.
 *
 * Caller must be an authenticated CUSTOMER session (not the anonymous guest).
 * Returns a display summary, quantity conflicts, and a one-time
 * `confirmationId` that must be echoed back by `confirmGuestCartMigration`.
 * No cart data is modified here.
 */
exports.getGuestCartMigrationPreview = onCall({ region: 'asia-south1' }, async (request) => {
    const auth = requireAuth(request);
    const customerUid = auth.uid;

    const { claimToken } = request.data || {};
    const parsed = parseClaimToken(claimToken);
    if (!parsed) throw new HttpsError('invalid-argument', 'invalid-claim-token');

    const claim = await requireValidClaim(parsed.claimId, parsed.secret);
    if (claim.status === 'claimed') {
        throw new HttpsError('failed-precondition', 'claim-already-used');
    }
    requirePendingClaim(claim);

    if (customerUid === claim.anonUid) {
        throw new HttpsError(
            'failed-precondition',
            'preview-requires-customer-identity'
        );
    }

    const [guestItems, customerItems] = await Promise.all([
        readCartItems(claim.anonUid),
        readCartItems(customerUid),
    ]);

    const merge = mergeCartLines(guestItems, customerItems);
    const writeCount = countMigrationWrites({
        mergedItemCount: merge.items.length,
        guestItemCount: guestItems.length,
        customerItemCount: customerItems.length,
    });
    const readCount = countMigrationReads({
        guestItemCount: guestItems.length,
        customerItemCount: customerItems.length,
    });
    const docAccessCount = writeCount + readCount;
    const tooLarge =
        writeCount > MAX_TX_WRITES || docAccessCount > MAX_TX_DOC_ACCESSES;

    const confirmationId = crypto.randomBytes(16).toString('base64url');
    const now = Date.now();

    // Deterministic session document ID lets confirm read the session inside
    // the migration transaction (all reads before any write).
    await db.collection(SESSIONS_COL).doc(confirmationId).set({
        schema: 'dealsonwheels.guest-cart-migration-session',
        version: 1,
        claimId: parsed.claimId,
        customerUid,
        confirmationId,
        summaryHash: hashJson(merge.summary),
        createdAt: now,
        expiresAt: now + SESSION_TTL_MS,
        usedAt: null,
    });

    // Display-safe projection only. Prices are included because the customer
    // must review them; claim tokens, ownership internals and Admin details
    // are never returned.
    const itemSummaries = merge.items.map((item) => ({
        id: item.id,
        name: typeof item.name === 'string' ? item.name : 'Item',
        description:
            typeof item.description === 'string' ? item.description : null,
        quantity: Number.isSafeInteger(item.quantity) ? item.quantity : 0,
        overflowQuantity: Number.isSafeInteger(item.overflowQuantity)
            ? item.overflowQuantity
            : 0,
        guestQuantity: Number.isSafeInteger(item.guestQuantity)
            ? item.guestQuantity
            : 0,
        customerQuantity: Number.isSafeInteger(item.customerQuantity)
            ? item.customerQuantity
            : 0,
        unitPrice:
            item.unitPrice &&
            typeof item.unitPrice === 'object' &&
            typeof item.unitPrice.amountMinor === 'number' &&
            typeof item.unitPrice.currency === 'string'
                ? {
                      currency: item.unitPrice.currency,
                      amountMinor: item.unitPrice.amountMinor,
                  }
                : null,
        legacyPrice:
            typeof item.legacyPrice === 'string' ? item.legacyPrice : null,
        priceStatus: item.priceStatus || 'missing',
        priceStatusDetail:
            typeof item.priceStatusDetail === 'string'
                ? item.priceStatusDetail
                : null,
        source: item.source === 'legacy' ? 'legacy' : 'catalog',
        origin:
            item.guestQuantity > 0 && item.customerQuantity > 0
                ? 'both'
                : item.guestQuantity > 0 || item.guestOverflow > 0
                  ? 'guest'
                  : 'customer',
    }));

    return {
        ok: true,
        confirmationId,
        summary: merge.summary,
        conflicts: merge.conflicts,
        itemSummaries,
        sessionExpiresAt: now + SESSION_TTL_MS,
        writeCount,
        writeLimit: MAX_TX_WRITES,
        readCount,
        docAccessCount,
        docAccessLimit: MAX_TX_DOC_ACCESSES,
        tooLarge,
    };
});

/**
 * Callable: execute the migration transactionally after explicit customer
 * confirmation.
 *
 * Requires a valid, unexpired confirmation session created by the preview
 * callable for this exact (claimId, customerUid, confirmationId). Every cart
 * read happens inside the migration transaction before any write. The whole
 * migration — customer cart writes, single-use claim flip, guest cart
 * cleanup, lock update and audit record — commits in one transaction.
 */
exports.confirmGuestCartMigration = onCall({ region: 'asia-south1' }, async (request) => {
    const auth = requireAuth(request);
    const customerUid = auth.uid;

    const { claimToken, confirmationId } = request.data || {};
    const parsed = parseClaimToken(claimToken);
    if (!parsed) throw new HttpsError('invalid-argument', 'invalid-claim-token');
    if (typeof confirmationId !== 'string' || !confirmationId) {
        throw new HttpsError('invalid-argument', 'confirmation-required');
    }

    // Fast pre-checks outside the transaction for clear client errors. The
    // transaction repeats every check against fresh reads.
    const claim = await requireValidClaim(parsed.claimId, parsed.secret);
    if (claim.status === 'claimed') {
        if (claim.usedBy === customerUid && claim.lastResult) {
            // Idempotent retry by the same customer returns the stored result.
            return { ok: true, idempotent: true, ...claim.lastResult };
        }
        throw new HttpsError('permission-denied', 'claim-already-used');
    }
    requirePendingClaim(claim);

    const anonUid = claim.anonUid;
    const claimRef = db.collection(CLAIMS_COL).doc(parsed.claimId);
    const lockRef = db.collection(CLAIM_LOCKS_COL).doc(anonUid);
    const sessionRef = db.collection(SESSIONS_COL).doc(confirmationId);
    const customerMetaRef = db.collection('carts').doc(customerUid);
    const guestMetaRef = db.collection('carts').doc(anonUid);
    const customerItemsRef = customerMetaRef.collection('items');
    const guestItemsRef = guestMetaRef.collection('items');

    let result;
    try {
        result = await db.runTransaction(async (tx) => {
            // -----------------------------------------------------------------
            // 1) ALL READS FIRST. The customer and guest metadata documents are
            //    read inside the transaction and act as serialization points:
            //    every whole-cart provider save writes the metadata document,
            //    so a concurrent save conflicts here and this callback re-runs
            //    with fresh item reads (recomputing the merge each attempt).
            // -----------------------------------------------------------------
            const claimDoc = await tx.get(claimRef);
            const sessionDoc = await tx.get(sessionRef);
            const lockDoc = await tx.get(lockRef);
            const customerMetaSnap = await tx.get(customerMetaRef);
            const guestMetaSnap = await tx.get(guestMetaRef);
            const customerItemsSnap = await tx.get(customerItemsRef);
            const guestItemsSnap = await tx.get(guestItemsRef);

            if (!claimDoc.exists) {
                throw new HttpsError('not-found', 'claim-missing');
            }
            const currentClaim = claimDoc.data();

            // Capture the customer cart revision before the migration so the
            // metadata write bumps it. Any client save based on a pre-migration
            // revision will be rejected by revision fencing.
            let currentCustomerRevision = 0;
            if (customerMetaSnap.exists) {
                const meta = customerMetaSnap.data();
                currentCustomerRevision =
                    Number.isSafeInteger(meta.revision) && meta.revision >= 0
                        ? meta.revision
                        : 0;
            }
            if (currentClaim.status === 'claimed') {
                if (
                    currentClaim.usedBy === customerUid &&
                    currentClaim.lastResult
                ) {
                    return {
                        idempotent: true,
                        lastResult: currentClaim.lastResult,
                    };
                }
                throw new HttpsError('permission-denied', 'claim-already-used');
            }
            if (currentClaim.status !== 'pending') {
                throw new HttpsError('failed-precondition', 'claim-unavailable');
            }
            if (
                typeof currentClaim.expiresAt !== 'number' ||
                Date.now() > currentClaim.expiresAt
            ) {
                throw new HttpsError('failed-precondition', 'claim-expired');
            }
            if (currentClaim.anonUid !== anonUid) {
                throw new HttpsError('failed-precondition', 'claim-mismatch');
            }

            const now = Date.now();
            const session = sessionDoc.exists ? sessionDoc.data() : null;
            if (
                !session ||
                session.claimId !== parsed.claimId ||
                session.customerUid !== customerUid ||
                session.usedAt != null ||
                typeof session.expiresAt !== 'number' ||
                now > session.expiresAt
            ) {
                throw new HttpsError(
                    'failed-precondition',
                    'migration-session-invalid'
                );
            }

            // A lock pointing at a different claim means this capability was
            // superseded (only possible after expiry). Fail instead of
            // migrating with a stale capability.
            let lockCreatedAt = now;
            let lockExpiresAt = now;
            if (lockDoc.exists) {
                const lock = lockDoc.data();
                if (lock.claimId !== parsed.claimId) {
                    throw new HttpsError(
                        'failed-precondition',
                        'claim-superseded'
                    );
                }
                if (lock.status === 'used') {
                    throw new HttpsError(
                        'failed-precondition',
                        'claim-unavailable'
                    );
                }
                if (Number.isSafeInteger(lock.createdAt)) {
                    lockCreatedAt = lock.createdAt;
                }
                if (Number.isSafeInteger(lock.expiresAt)) {
                    lockExpiresAt = lock.expiresAt;
                }
            }

            // Fresh merge recomputed from THIS attempt's transactional reads.
            const guestItems = snapshotItems(guestItemsSnap);
            const customerItems = snapshotItems(customerItemsSnap);
            const merge = mergeCartLines(guestItems, customerItems);

            // -----------------------------------------------------------------
            // 2) WRITE BUDGET GUARD — before any mutation. Oversized carts are
            //    rejected whole; nothing is truncated or partially migrated.
            // -----------------------------------------------------------------
            const writeCount = countMigrationWrites({
                mergedItemCount: merge.items.length,
                guestItemCount: guestItems.length,
                customerItemCount: customerItems.length,
            });
            const readCount = countMigrationReads({
                guestItemCount: guestItems.length,
                customerItemCount: customerItems.length,
            });
            assertTransactionBudget({ writeCount, readCount });

            const migrationId = crypto.randomBytes(12).toString('hex');
            const usedAt = Date.now();

            // Pre-compute and validate every customer item reference before
            // writing, so an invalid merged ID aborts before staging writes.
            const desiredCustomerDocs = merge.items.map((item) => {
                const docId =
                    typeof item.id === 'string' && item.id
                        ? item.id
                        : item.productId;
                if (typeof docId !== 'string' || docId.length === 0) {
                    throw new HttpsError(
                        'failed-precondition',
                        'invalid-merged-item'
                    );
                }
                const {
                    guestQuantity,
                    customerQuantity,
                    guestOverflow,
                    customerOverflow,
                    conflicts,
                    ...doc
                } = item;
                void guestQuantity;
                void customerQuantity;
                void guestOverflow;
                void customerOverflow;
                void conflicts;
                return {
                    docId,
                    ref: customerItemsRef.doc(docId), // may throw on invalid path
                    data: { ...doc, id: docId, updatedAt: usedAt },
                };
            });
            const desiredCustomerIds = new Set(
                desiredCustomerDocs.map((entry) => entry.docId)
            );

            // -----------------------------------------------------------------
            // 3) WRITES. Guest cleanup, claim flip, lock update and audit all
            //    commit in the SAME transaction as the verified customer write.
            // -----------------------------------------------------------------
            desiredCustomerDocs.forEach((entry) => {
                tx.set(entry.ref, entry.data);
            });
            customerItemsSnap.docs.forEach((docSnap) => {
                if (!desiredCustomerIds.has(docSnap.id)) {
                    tx.delete(docSnap.ref);
                }
            });
            tx.set(
                customerMetaRef,
                toMetaDoc(customerUid, merge.items, currentCustomerRevision)
            );

            tx.set(claimRef, {
                ...currentClaim,
                status: 'claimed',
                usedBy: customerUid,
                usedAt,
                lastResult: {
                    migrationId,
                    summary: merge.summary,
                    conflicts: merge.conflicts,
                },
            });

            tx.set(lockRef, {
                schema: 'dealsonwheels.guest-cart-claim-lock',
                version: 1,
                anonUid,
                claimId: parsed.claimId,
                status: 'used',
                usedBy: customerUid,
                createdAt: lockCreatedAt,
                expiresAt: lockExpiresAt,
                updatedAt: usedAt,
            });

            // Guest cleanup — only inside the same transaction as the
            // verified customer-cart write, so cleanup can never happen
            // without a successful migration (verification before cleanup).
            guestItemsSnap.docs.forEach((docSnap) => {
                tx.delete(docSnap.ref);
            });
            tx.delete(guestMetaRef);

            // Audit metadata. Sensitive claim tokens are never recorded:
            // only the claim document ID and identity binding information.
            tx.set(db.collection(MIGRATIONS_COL).doc(migrationId), {
                schema: 'dealsonwheels.guest-cart-migration',
                version: 1,
                claimId: parsed.claimId,
                anonUid,
                customerUid,
                summary: merge.summary,
                conflicts: merge.conflicts,
                writeCount,
                createdAt: usedAt,
                authority: 'cloud-function',
            });

            return {
                migrationId,
                summary: merge.summary,
                conflicts: merge.conflicts,
            };
        });
    } catch (error) {
        if (error instanceof HttpsError) throw error;
        throw new HttpsError('internal', 'migration-failed');
    }

    // Consume the confirmation session (single-use) after a successful
    // migration; best-effort only, migration result already committed.
    try {
        await db
            .collection(SESSIONS_COL)
            .doc(confirmationId)
            .update({ usedAt: Date.now() });
    } catch {
        // Non-fatal: session expiry already bounds its usefulness.
    }

    if (result.idempotent) {
        return { ok: true, idempotent: true, ...result.lastResult };
    }
    return { ok: true, ...result };
});

// CP6.1 — COD Checkout & Order Lifecycle
const checkout = require('./checkout.js');
exports.createOrder = checkout.createOrder;
exports.updateOrderStatus = checkout.updateOrderStatus;
exports.cancelOrder = checkout.cancelOrder;
exports.confirmPaymentCollection = checkout.confirmPaymentCollection;
