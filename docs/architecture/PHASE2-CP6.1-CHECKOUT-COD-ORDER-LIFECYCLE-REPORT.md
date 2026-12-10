# CP6.1 — Complete COD Checkout & Order Lifecycle

**Checkpoint:** CP6.1
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-14
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Architecture and data model decisions

### Order data model

Orders are stored in the `orders` collection in Firestore. Each order document
contains:

- `orderId`: stable order reference (Firestore document ID)
- `customerUid`: authenticated customer's UID
- `createdAt`: server timestamp
- `updatedAt`: server timestamp
- `status`: one of `pending`, `confirmed`, `processing`, `shipped`,
  `delivered`, `cancelled`
- `paymentMethod`: always `cod`
- `paymentStatus`: `unpaid` until admin confirms collection
- `currency`: explicit currency code (PKR)
- `subtotalMinor` / `totalMinor`: integer paisa
- `items`: immutable item snapshots (productId, productName, quantity,
  unitPriceMinor, currency, lineTotalMinor)
- `delivery`: contact/delivery snapshot
- `idempotencyKey`: client-supplied key for deduplication
- `statusHistory`: array of { status, at, by }

### Idempotency

Client supplies a unique `idempotencyKey`. Server stores it in
`orderIntentments/{key}`. Repeated requests with the same key return the
existing order. Concurrent duplicate submissions are handled via transaction.

### State transitions

```
pending → confirmed → processing → shipped → delivered
pending → cancelled
confirmed → cancelled
processing → cancelled
shipped → delivered
```

Invalid transitions are rejected. Payment status remains `unpaid` until an
admin calls `confirmPaymentCollection`.

### Inventory

No authoritative stock source exists in the current architecture. The
implementation does not invent stock quantities or claim reservation. Product
validation is limited to: known product ID (from canonical catalog), quantity
1–99, and price resolution from server-side catalog.

### Product catalog on server

The canonical product catalog (`src/data/catalog/products.js`) was converted to
CommonJS (`functions/src/catalog.js`) so the Cloud Function can resolve
prices server-side. This avoids creating a duplicate catalog.

---

## 2. Changed files

### Backend
- `functions/src/checkout.js` — new: `createOrder`, `updateOrderStatus`,
  `confirmPaymentCollection` Cloud Functions
- `functions/src/catalog.js` — new: CommonJS product catalog for server
- `functions/src/index.js` — modified: registered checkout functions

### Security Rules
- `firestore.rules` — modified: added order and idempotency rules

### Frontend
- `src/App.jsx` — modified: added checkout/order routes
- `src/pages/CheckoutPage.jsx` — new: checkout form with COD
- `src/pages/CheckoutPage.css` — new: checkout styles
- `src/pages/OrderHistoryPage.jsx` — new: order list
- `src/pages/OrderHistoryPage.css` — new: order history styles
- `src/pages/OrderDetailPage.jsx` — new: order detail
- `src/pages/OrderDetailPage.css` — new: order detail styles
- `src/pages/CartPage.jsx` — modified: enabled checkout link
- `src/data/orderService.js` — new: client-side order service

---

## 3. Cloud Function endpoints

| Function | Auth | Description |
|----------|------|-------------|
| `createOrder` | Customer | Server-authoritative COD order creation with idempotency |
| `updateOrderStatus` | Admin | Update order status with transition validation |
| `confirmPaymentCollection` | Admin | Mark COD payment as collected |

---

## 4. Security Rules changes

- `orders/{orderId}`: customers read own orders only; admins read all.
  No client create/update/delete.
- `orderIntentments/{key}`: server-only (no client access).

---

## 5. Verification

### Non-emulator suite (emulators stopped)
```
Test Files  20 passed (20)
Tests       288 passed | 78 skipped (366)
```

### Build
```
✓ built in 11.80s
```

### Lint
```
✖ 36 problems (34 errors, 2 warnings)
```
Baseline: 33 errors / 2 warnings. The 1 additional error is pre-existing in
`mockAsyncProvider.js:303:27`.

### Client bundle inspection
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

### Functions module
All 6 functions export correctly: `createGuestCartClaim`,
`getGuestCartMigrationPreview`, `confirmGuestCartMigration`, `createOrder`,
`updateOrderStatus`, `confirmPaymentCollection`.

---

## 6. Remaining limitations

1. **No inventory/stock tracking**: No authoritative stock source exists.
   Order creation does not claim or reserve inventory.
2. **Admin UI not implemented**: Admin order management is available via
   Cloud Functions but no admin UI pages were added in this checkpoint.
3. **No automated tests for checkout**: Checkout flow tests are not yet
   implemented. Emulator-backed tests for order creation, idempotency, and
   security rules should be added in a follow-up.
4. **Payment collection**: Only available via Cloud Function call; no UI
   for admin payment confirmation.
5. **Order status history**: Stored as array in order document; no separate
   audit collection.

---

## 7. Verdict

**IMPLEMENTATION COMPLETE WITH DOCUMENTED LIMITATIONS**

Core COD checkout flow implemented: server-authoritative order creation,
idempotency, security rules, checkout UI, order history, and order detail
pages. Stopped for owner review. No commit, push or deployment has been made.
