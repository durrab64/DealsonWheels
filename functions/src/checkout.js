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

const db = admin.firestore();

const ORDERS_COL = 'orders';
const IDEMPOTENCY_COL = 'orderIntentments';
const MAX_QTY_PER_PRODUCT = 99;

const VALID_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'];
const STATUS_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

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

  // 6. Create order in transaction
  const orderId = db.collection(ORDERS_COL).doc().id;
  const now = FieldValue.serverTimestamp();
  const historyNow = Timestamp.now();

  const order = {
    orderId,
    customerUid,
    createdAt: now,
    updatedAt: now,
    status: 'pending',
    paymentMethod: 'cod',
    paymentStatus: 'unpaid',
    currency,
    subtotalMinor,
    totalMinor: subtotalMinor,
    items: orderItems,
    delivery,
    idempotencyKey,
    statusHistory: [{ status: 'pending', at: historyNow, by: 'system' }],
  };

  await db.runTransaction(async (tx) => {
    // Idempotency check inside transaction
    const idempSnap = await tx.get(idempotencyRef);
    if (idempSnap.exists) {
      // Already created by concurrent request
      return;
    }

    // Create order
    tx.set(db.collection(ORDERS_COL).doc(orderId), order);

    // Create idempotency record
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

  return { ok: true, orderId, idempotent: false, order };
});

// Status update function (admin only)
const updateOrderStatus = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'auth-required');
  }

  // Check admin claim
  const token = request.auth.token;
  if (!token || !token.admin) {
    throw new HttpsError('permission-denied', 'admin-required');
  }

  const data = request.data || {};
  const orderId = data.orderId;
  const newStatus = data.newStatus;

  if (!orderId || typeof orderId !== 'string') {
    throw new HttpsError('invalid-argument', 'order-id-required');
  }
  if (!VALID_STATUSES.includes(newStatus)) {
    throw new HttpsError('invalid-argument', 'invalid-status');
  }

  const orderRef = db.collection(ORDERS_COL).doc(orderId);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) {
    throw new HttpsError('not-found', 'order-not-found');
  }

  const order = orderSnap.data();
  const currentStatus = order.status;

  if (!STATUS_TRANSITIONS[currentStatus] || !STATUS_TRANSITIONS[currentStatus].includes(newStatus)) {
    throw new HttpsError('failed-precondition', 'invalid-transition');
  }

  const now = FieldValue.serverTimestamp();
  const historyNow = Timestamp.now();
  const history = order.statusHistory || [];
  history.push({ status: newStatus, at: historyNow, by: request.auth.uid });

  await orderRef.update({
    status: newStatus,
    updatedAt: now,
    statusHistory: history,
  });

  return { ok: true, orderId, newStatus };
});

// Confirm payment collection (admin only)
const confirmPaymentCollection = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'auth-required');
  }

  const token = request.auth.token;
  if (!token || !token.admin) {
    throw new HttpsError('permission-denied', 'admin-required');
  }

  const data = request.data || {};
  const orderId = data.orderId;

  if (!orderId || typeof orderId !== 'string') {
    throw new HttpsError('invalid-argument', 'order-id-required');
  }

  const orderRef = db.collection(ORDERS_COL).doc(orderId);
  const orderSnap = await orderRef.get();
  if (!orderSnap.exists) {
    throw new HttpsError('not-found', 'order-not-found');
  }

  const order = orderSnap.data();
  if (order.paymentStatus === 'collected') {
    return { ok: true, orderId, idempotent: true };
  }

  const now = FieldValue.serverTimestamp();
  await orderRef.update({
    paymentStatus: 'collected',
    paymentCollectedAt: now,
    paymentCollectedBy: request.auth.uid,
    updatedAt: now,
  });

  return { ok: true, orderId, idempotent: false };
});

module.exports = {
  createOrder,
  updateOrderStatus,
  confirmPaymentCollection,
};
