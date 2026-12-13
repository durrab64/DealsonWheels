// @vitest-environment node

/**
 * CP6.1 — COD Checkout & Order Lifecycle
 *
 * createOrder Cloud Function: server-authoritative order creation.
 *
 * Security model:
 * - Client submits: cart item IDs+quantities, delivery details, idempotency key.
 * - Server resolves prices from canonical catalog (functions/src/catalog.js).
 * - Server loads customer cart from Firestore to verify items.
 * - Totals calculated in integer paisa (no floating point).
 * - Order created with COD payment status unpaid.
 * - Idempotent: same idempotency key returns existing order.
 * - Cart is NOT emptied until order is committed.
 */

const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const crypto = require('crypto');
const { productsById } = require('./catalog.js');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const {
  validateTransition,
  canCustomerCancel,
} = require('./orderLifecycle.js');
const {
  CONFIG_PATH: DELIVERY_CONFIG_PATH,
  DeliveryConfigError,
  validateDeliveryConfig,
  assertCoverage,
  computeOrderTotal,
} = require('./deliveryConfig.js');

const db = admin.firestore();

const ORDERS_COL = 'orders';
const IDEMPOTENCY_COL = 'orderIntentments';
const MAX_QTY_PER_PRODUCT = 99;

const validateDelivery = (delivery) => {
  if (!delivery || typeof delivery !== 'object') {
    throw new HttpsError('invalid-argument', 'delivery-required');
  }
  const required = ['recipientName', 'phone', 'city', 'area', 'address'];
  for (const field of required) {
    if (!delivery[field] || typeof delivery[field] !== 'string' || !delivery[field].trim()) {
      throw new HttpsError('invalid-argument', `delivery-${field}-required`);
    }
  }
  // Phone: at least 10 digits
  const phoneDigits = delivery.phone.replace(/\D/g, '');
  if (phoneDigits.length < 10 || phoneDigits.length > 15) {
    throw new HttpsError('invalid-argument', 'invalid-phone-format');
  }
  // Address: reasonable length
  if (delivery.address.trim().length < 10) {
    throw new HttpsError('invalid-argument', 'address-too-short');
  }
  return {
    recipientName: delivery.recipientName.trim(),
    phone: delivery.phone.trim(),
    city: delivery.city.trim(),
    area: delivery.area.trim(),
    address: delivery.address.trim(),
    instructions: (delivery.instructions || '').trim(),
  };
};

const createOrder = onCall({ region: 'asia-south1' }, async (request) => {
  // 1. Authenticate
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'auth-required');
  }
  const customerUid = request.auth.uid;

  // 2. Validate request
  const data = request.data || {};
  const idempotencyKey = data.idempotencyKey;
  if (!idempotencyKey || typeof idempotencyKey !== 'string' || idempotencyKey.length < 8) {
    throw new HttpsError('invalid-argument', 'idempotency-key-required');
  }

  const delivery = validateDelivery(data.delivery);

  // 3. Check idempotency
  const idempotencyRef = db.collection(IDEMPOTENCY_COL).doc(idempotencyKey);
  const idempotencySnap = await idempotencyRef.get();
  if (idempotencySnap.exists) {
    const existing = idempotencySnap.data();
    if (existing.customerUid !== customerUid) {
      throw new HttpsError('permission-denied', 'idempotency-key-mismatch');
    }
    // Return existing order
    const orderSnap = await db.collection(ORDERS_COL).doc(existing.orderId).get();
    return { ok: true, orderId: existing.orderId, idempotent: true, order: orderSnap.data() };
  }

  // 4. Load customer cart from Firestore
  const cartMetaRef = db.collection('carts').doc(customerUid);
  const cartMetaSnap = await cartMetaRef.get();
  if (!cartMetaSnap.exists) {
    throw new HttpsError('failed-precondition', 'empty-cart');
  }
  const cartMeta = cartMetaSnap.data();
  const itemsSnap = await cartMetaRef.collection('items').get();
  if (itemsSnap.empty) {
    throw new HttpsError('failed-precondition', 'empty-cart');
  }

  // 5. Validate items and resolve prices
  const cartItems = itemsSnap.docs.map((d) => d.data());
  const orderItems = [];
  let subtotalMinor = 0;
  let currency = 'PKR';

  for (const item of cartItems) {
    const productId = item.id || item.productId;
    if (!productId || typeof productId !== 'string') {
      throw new HttpsError('invalid-argument', 'invalid-product-id');
    }
    const qty = item.quantity;
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_PRODUCT) {
      throw new HttpsError('invalid-argument', 'invalid-quantity');
    }

    const product = productsById[productId];
    if (!product) {
      throw new HttpsError('invalid-argument', `unknown-product:${productId}`);
    }

    const unitPriceMinor = product.priceMinor;
    const lineTotalMinor = unitPriceMinor * qty;
    subtotalMinor += lineTotalMinor;

    orderItems.push({
      productId,
      productName: product.name,
      quantity: qty,
      unitPriceMinor,
      currency: product.currency,
      lineTotalMinor,
    });

    if (product.currency !== currency) {
      currency = product.currency; // use last; all should be PKR
    }
  }

  // 6. Create order in transaction.
  const orderId = db.collection(ORDERS_COL).doc().id;
  const orderRef = db.collection(ORDERS_COL).doc(orderId);
  const deliveryConfigRef = db.doc(DELIVERY_CONFIG_PATH);
  const now = FieldValue.serverTimestamp();
  const historyNow = Timestamp.now();

  let order = null;
  let idempotentResult = null;

  try {
    await db.runTransaction(async (tx) => {
      // --- ALL READS FIRST ---
      const idempSnap = await tx.get(idempotencyRef);
      if (idempSnap.exists) {
        // Already created by a concurrent request: return the same order.
        const existing = idempSnap.data();
        const existingOrderSnap = await tx.get(
          db.collection(ORDERS_COL).doc(existing.orderId)
        );
        idempotentResult = {
          ok: true,
          orderId: existing.orderId,
          idempotent: true,
          order: existingOrderSnap.data(),
        };
        return;
      }

      // Trusted delivery configuration: read in the transaction so a
      // concurrent configuration change retries this callback with a
      // consistent snapshot instead of mixing versions.
      const configSnap = await tx.get(deliveryConfigRef);
      const configData = configSnap.exists ? configSnap.data() : null;
      const deliveryConfig = validateDeliveryConfig(configData);
      assertCoverage(deliveryConfig, delivery.city, delivery.area);
      const deliveryFeeMinor = deliveryConfig.feeMinor;
      const totalMinor = computeOrderTotal(subtotalMinor, deliveryFeeMinor);

      // Distinct configuration revision snapshot: the server-written
      // `updatedAt` changes on every admin save, unlike the constant schema
      // `version`. Historical behavior is unaffected when it is absent.
      const configUpdatedAt = configData && configData.updatedAt;
      const deliveryConfigRevision =
        configUpdatedAt && typeof configUpdatedAt.toMillis === 'function'
          ? String(configUpdatedAt.toMillis())
          : configUpdatedAt && Number.isSafeInteger(configUpdatedAt.seconds)
            ? String(configUpdatedAt.seconds * 1000)
            : null;

      // --- WRITES ---
      order = {
        orderId,
        customerUid,
        createdAt: now,
        updatedAt: now,
        status: 'pending',
        paymentMethod: 'cod',
        paymentStatus: 'unpaid',
        currency,
        subtotalMinor,
        deliveryFeeMinor,
        totalMinor,
        deliveryConfigVersion: deliveryConfig.version,
        deliveryConfigRevision,
        items: orderItems,
        delivery,
        idempotencyKey,
        statusHistory: [{ status: 'pending', at: historyNow, by: 'system' }],
      };

      tx.set(orderRef, order);

      tx.set(idempotencyRef, {
        customerUid,
        orderId,
        createdAt: now,
      });

      // Empty cart (only after order committed)
      tx.delete(cartMetaRef);
      for (const itemDoc of itemsSnap.docs) {
        tx.delete(itemDoc.ref);
      }
    });
  } catch (error) {
    if (error instanceof DeliveryConfigError) {
      throw new HttpsError('failed-precondition', error.code, {
        message: error.message,
      });
    }
    throw error;
  }

  if (idempotentResult) return idempotentResult;
  return { ok: true, orderId, idempotent: false, order };
});

/**
 * Map a lifecycle validation code to an HttpsError code.
 */
const LIFECYCLE_ERROR_CODES = {
  'invalid-status': 'invalid-argument',
  'invalid-transition': 'failed-precondition',
  'permission-denied': 'permission-denied',
  'reason-required': 'invalid-argument',
  'reason-too-long': 'invalid-argument',
  'payment-required': 'failed-precondition',
  'payment-amount-mismatch': 'failed-precondition',
};

const lifecycleError = (check) =>
  new HttpsError(
    LIFECYCLE_ERROR_CODES[check.code] || 'failed-precondition',
    check.code,
    { message: check.message }
  );

const appendHistory = (order, entry) => {
  const history = Array.isArray(order.statusHistory) ? [...order.statusHistory] : [];
  history.push(entry);
  return history;
};

// Status update function (admin only). All transitions are validated against
// the shared lifecycle matrix (P3-CP2), inside a transaction so concurrent
// admin actions cannot both apply.
const updateOrderStatus = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'auth-required');
  }

  const token = request.auth.token;
  if (!token || token.admin !== true) {
    throw new HttpsError('permission-denied', 'admin-required');
  }

  const data = request.data || {};
  const orderId = data.orderId;
  const newStatus = data.newStatus;
  const reason = typeof data.reason === 'string' ? data.reason : '';

  if (!orderId || typeof orderId !== 'string') {
    throw new HttpsError('invalid-argument', 'order-id-required');
  }
  if (!newStatus || typeof newStatus !== 'string') {
    throw new HttpsError('invalid-argument', 'invalid-status');
  }

  const orderRef = db.collection(ORDERS_COL).doc(orderId);

  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', 'order-not-found');
    }
    const order = orderSnap.data();

    const check = validateTransition({
      from: order.status,
      to: newStatus,
      actor: 'admin',
      reason,
      paymentStatus: order.paymentStatus,
      paymentCollectedAmountMinor: order.paymentCollectedAmountMinor,
      orderTotalMinor: order.totalMinor,
    });
    if (!check.ok) throw lifecycleError(check);

    const now = FieldValue.serverTimestamp();
    const trimmedReason = reason.trim();
    const update = {
      status: newStatus,
      updatedAt: now,
      statusHistory: appendHistory(order, {
        status: newStatus,
        fromStatus: order.status,
        at: Timestamp.now(),
        by: request.auth.uid,
        actorRole: 'admin',
        reason: trimmedReason || null,
      }),
    };

    if (newStatus === 'shipped') {
      update.shippedAt = now;
      if (order.status === 'delivery_failed') {
        update.redispatchCount = (order.redispatchCount || 0) + 1;
      }
    }
    if (newStatus === 'out_for_delivery') update.outForDeliveryAt = now;
    if (newStatus === 'delivered') update.deliveredAt = now;
    if (newStatus === 'completed') update.completedAt = now;
    if (newStatus === 'cancelled') {
      update.cancelledAt = now;
      update.cancelledBy = request.auth.uid;
      update.cancelledByRole = 'admin';
      update.cancellationReason = trimmedReason;
    }
    if (newStatus === 'rejected') {
      update.rejectedAt = now;
      update.rejectedBy = request.auth.uid;
      update.rejectionReason = trimmedReason;
    }
    if (newStatus === 'delivery_failed') {
      update.deliveryFailedAt = now;
      update.deliveryFailureReason = trimmedReason;
      update.deliveryFailureCount = (order.deliveryFailureCount || 0) + 1;
      update.deliveryAttempts = [
        ...(Array.isArray(order.deliveryAttempts) ? order.deliveryAttempts : []),
        { at: Timestamp.now(), by: request.auth.uid, reason: trimmedReason },
      ];
    }

    tx.update(orderRef, update);
    return { ok: true, orderId, newStatus };
  });
});

// Customer (or admin) cancellation before dispatch (D2/D15, OD-4).
//
// Reservation-release boundary: no inventory logic exists yet. If the order
// carries a `stockReservation`, this records `stockReservationReleasePending`
// so the inventory checkpoint can release it atomically in this same
// transaction. Nothing is released here.
const cancelOrder = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'auth-required');
  }

  const data = request.data || {};
  const orderId = data.orderId;
  const reason = typeof data.reason === 'string' ? data.reason : '';
  const isAdmin = request.auth.token && request.auth.token.admin === true;

  if (!orderId || typeof orderId !== 'string') {
    throw new HttpsError('invalid-argument', 'order-id-required');
  }

  const orderRef = db.collection(ORDERS_COL).doc(orderId);

  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', 'order-not-found');
    }
    const order = orderSnap.data();

    if (!isAdmin && order.customerUid !== request.auth.uid) {
      throw new HttpsError('permission-denied', 'not-order-owner');
    }

    const actor = isAdmin ? 'admin' : 'customer';

    // Customer cancellation is bounded to pre-dispatch statuses (D2/D15).
    if (actor === 'customer' && !canCustomerCancel(order.status)) {
      throw new HttpsError(
        'failed-precondition',
        'cancellation-not-allowed',
        { message: 'Orders can only be cancelled by the customer before dispatch' }
      );
    }

    const check = validateTransition({
      from: order.status,
      to: 'cancelled',
      actor,
      reason,
    });
    if (!check.ok) throw lifecycleError(check);

    const now = FieldValue.serverTimestamp();
    const trimmedReason = reason.trim();
    const update = {
      status: 'cancelled',
      updatedAt: now,
      cancelledAt: now,
      cancelledBy: request.auth.uid,
      cancelledByRole: actor,
      cancellationReason: trimmedReason || null,
      statusHistory: appendHistory(order, {
        status: 'cancelled',
        fromStatus: order.status,
        at: Timestamp.now(),
        by: request.auth.uid,
        actorRole: actor,
        reason: trimmedReason || null,
      }),
    };

    // Boundary for the inventory checkpoint: do not release here.
    if (order.stockReservation) {
      update.stockReservationReleasePending = true;
    }

    tx.update(orderRef, update);
    return { ok: true, orderId, status: 'cancelled', actor };
  });
});

// Confirm payment collection (admin only).
//
// Transactional: the order is re-read inside the transaction, the collected
// amount must equal the trusted order total, and a duplicate confirmation is
// idempotent. The client can never set the amount.
const confirmPaymentCollection = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'auth-required');
  }

  const token = request.auth.token;
  if (!token || token.admin !== true) {
    throw new HttpsError('permission-denied', 'admin-required');
  }

  const data = request.data || {};
  const orderId = data.orderId;
  const amountMinor = data.amountMinor;

  if (!orderId || typeof orderId !== 'string') {
    throw new HttpsError('invalid-argument', 'order-id-required');
  }
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    throw new HttpsError('invalid-argument', 'amount-required');
  }

  const orderRef = db.collection(ORDERS_COL).doc(orderId);

  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', 'order-not-found');
    }
    const order = orderSnap.data();

    // D10 (P3-CP2.1): COD is collected on delivery. A repeat confirmation
    // after completion stays idempotent, but a FIRST collection is only
    // allowed once the order is delivered.
    if (order.paymentStatus !== 'collected' && order.status !== 'delivered') {
      throw new HttpsError(
        'failed-precondition',
        'payment-requires-delivery',
        { message: 'COD payment can only be confirmed after delivery' }
      );
    }

    if (order.paymentStatus === 'collected') {
      // Idempotent: return the recorded amount; reject a contradicting one.
      if (
        Number.isSafeInteger(order.paymentCollectedAmountMinor) &&
        order.paymentCollectedAmountMinor !== amountMinor
      ) {
        throw new HttpsError('failed-precondition', 'payment-amount-mismatch');
      }
      return {
        ok: true,
        orderId,
        idempotent: true,
        paymentCollectedAmountMinor: order.paymentCollectedAmountMinor,
      };
    }

    if (amountMinor !== order.totalMinor) {
      throw new HttpsError(
        'failed-precondition',
        'payment-amount-mismatch',
        { message: 'Collected amount must equal the order total' }
      );
    }

    const now = FieldValue.serverTimestamp();
    tx.update(orderRef, {
      paymentStatus: 'collected',
      paymentCollectedAt: now,
      paymentCollectedBy: request.auth.uid,
      paymentCollectedAmountMinor: amountMinor,
      updatedAt: now,
    });

    return { ok: true, orderId, idempotent: false };
  });
});

module.exports = {
  createOrder,
  updateOrderStatus,
  cancelOrder,
  confirmPaymentCollection,
};
