import { getFunctions, httpsCallable } from 'firebase/functions';
import { app } from '../firebase/config.js';

const functions = getFunctions(app, 'asia-south1');

export const createOrder = async ({ delivery, idempotencyKey }) => {
  const callable = httpsCallable(functions, 'createOrder');
  const result = await callable({ delivery, idempotencyKey });
  return result.data;
};

export const updateOrderStatus = async ({ orderId, newStatus, reason }) => {
  const callable = httpsCallable(functions, 'updateOrderStatus');
  const result = await callable({ orderId, newStatus, reason });
  return result.data;
};

export const cancelOrder = async ({ orderId, reason }) => {
  const callable = httpsCallable(functions, 'cancelOrder');
  const result = await callable({ orderId, reason });
  return result.data;
};

export const confirmPaymentCollection = async ({ orderId, amountMinor }) => {
  const callable = httpsCallable(functions, 'confirmPaymentCollection');
  const result = await callable({ orderId, amountMinor });
  return result.data;
};

export const getOrder = async (orderId) => {
  // Client reads via Firestore (rules allow owner/admin read)
  const { getFirestore, doc, getDoc } = await import('firebase/firestore');
  const db = getFirestore(app);
  const snap = await getDoc(doc(db, 'orders', orderId));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
};
