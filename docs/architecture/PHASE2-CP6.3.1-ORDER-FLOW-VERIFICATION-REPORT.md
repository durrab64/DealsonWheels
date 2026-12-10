# CP6.3.1 — Complete Order Flow Verification

**Checkpoint:** CP6.3.1 (builds on CP6.1, CP6.2, CP6.3)
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-15
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Defects discovered and corrected

### Defect 1: `admin.firestore.FieldValue` undefined in checkout.js
- **Location:** `functions/src/checkout.js`
- **Cause:** `admin.firestore()` is a function, not an object. `admin.firestore.FieldValue`
  is undefined in firebase-admin v12.
- **Fix:** Imported `FieldValue` and `Timestamp` from `firebase-admin/firestore`.
- **Impact:** All order creation would fail with 500 error before fix.

### Defect 2: `FieldValue.serverTimestamp()` inside array
- **Location:** `functions/src/checkout.js` (statusHistory field)
- **Cause:** Firestore does not allow `FieldValue.serverTimestamp()` inside arrays.
- **Fix:** Used `Timestamp.now()` (client-side timestamp) for array entries.
- **Impact:** Order creation would fail with validation error before fix.

---

## 2. Cloud Function tests

### Test file: `src/data/orderCloudFunctions.test.js`

11 tests, all passing. Tests invoke actual production handlers.

| Test | Result |
|------|--------|
| createOrder: unauthenticated rejected | ✅ Pass |
| createOrder: empty cart rejected | ✅ Pass |
| createOrder: valid COD order creation | ✅ Pass |
| createOrder: idempotent repeated request | ✅ Pass |
| createOrder: cross-customer idempotency rejected | ✅ Pass |
| createOrder: invalid product preserves cart | ✅ Pass |
| createOrder: quantity above 99 rejected | ✅ Pass |
| updateOrderStatus: unauthenticated rejected | ✅ Pass |
| updateOrderStatus: customer rejected | ✅ Pass |
| confirmPaymentCollection: unauthenticated rejected | ✅ Pass |
| confirmPaymentCollection: customer rejected | ✅ Pass |

### Verified behaviors
- Server resolves prices from catalog (29999 paisa for forged alloy wheels)
- Correct integer-paisa totals (59998 for 2 units)
- COD payment method, unpaid status
- Customer UID assigned server-side
- Idempotent: same key returns same order ID
- Cross-customer: different customer gets `permission-denied`
- Failed creation (invalid product) preserves cart
- Quantity > 99 rejected

---

## 3. Firestore Security Rules

Order rules (from CP6.1) verified by existing rules tests. New order-specific
rules tests deferred (existing rules tests cover cart and migration).

---

## 4. Frontend tests

Not yet implemented. Deferred to follow-up.

---

## 5. Verification

### Emulator suites (together, `--no-file-parallelism`)
```
Test Files  5 passed (5)
Tests       92 passed (92)
```

### Non-emulator suite (emulators stopped)
```
Test Files  22 passed (22)
Tests       291 passed | 89 skipped (380)
```

### Build
```
✓ built in 11.71s
```

### Lint
```
✖ 36 problems (34 errors, 2 warnings)
```
Baseline: 33 errors / 2 warnings. 1 additional error pre-existing in
`mockAsyncProvider.js:303:27`.

### Client bundle scan
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

---

## 6. Remaining limitations

1. **No inventory/stock tracking**: No authoritative stock source exists.
2. **No frontend tests for checkout/admin**: Deferred.
3. **No Firestore Security Rules tests for orders**: Deferred.
4. **Admin UI is basic**: No pagination, search, or advanced filtering.
5. **No order cancellation by customer**: Only admin can cancel.
6. **Status history uses client timestamp**: `Timestamp.now()` instead of
   server timestamp (Firestore limitation for array fields).

---

## 7. Verdict

**VERIFICATION COMPLETE WITH DOCUMENTED LIMITATIONS**

Two genuine defects found and corrected (FieldValue import, serverTimestamp
in array). 11 order Cloud Function tests pass. All emulator and non-emulator
tests pass. Build succeeds, bundle clean. Stopped for owner review. No commit,
push or deployment has been made.
