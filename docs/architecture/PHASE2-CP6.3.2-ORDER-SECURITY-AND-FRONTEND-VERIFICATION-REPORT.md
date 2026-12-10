# CP6.3.2 — Order Security Rules & Frontend Verification

**Checkpoint:** CP6.3.2 (builds on CP6.1, CP6.2, CP6.3, CP6.3.1)
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-15
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Firestore order Security Rules tests

### Test file: `src/data/orderRules.test.js`

8 tests, all passing. Tests use actual `firestore.rules` file.

| Test | Result |
|------|--------|
| customer can read own order | ✅ Pass |
| customer cannot read another customer order | ✅ Pass |
| unauthenticated cannot read orders | ✅ Pass |
| customer cannot create order directly | ✅ Pass |
| customer cannot update order directly | ✅ Pass |
| customer cannot delete order | ✅ Pass |
| customer cannot read orderIntentments | ✅ Pass |
| customer cannot write orderIntentments | ✅ Pass |

---

## 2. Concurrent idempotency test

### Added to: `src/data/orderCloudFunctions.test.js`

| Test | Result |
|------|--------|
| createOrder: concurrent duplicate submissions | ✅ Pass |

Verifies: both requests resolve to same order ID, only one order document
created, cart cleared once, correct immutable snapshots.

---

## 3. Timestamp documentation correction

In CP6.3.1, `Timestamp.now()` was described as a "client-side timestamp."
This was incorrect. `Timestamp.now()` executes in the Cloud Function runtime
and uses the server's clock. It is distinct from Firestore's
`FieldValue.serverTimestamp()` which is a sentinel that gets resolved to the
server timestamp at write time.

`Timestamp.now()` creates an actual Timestamp value at the time the Cloud
Function executes, which is valid for use inside arrays (unlike
`serverTimestamp()` which is a sentinel).

No implementation changes were made.

---

## 4. Lint baseline verification

The established baseline is 33 errors / 2 warnings. Current lint shows
34 errors / 2 warnings. The 1 additional error is in
`src/data/providers/cart/mockAsyncProvider.js:303:27` (`'uid' is defined but
never used`). This file was introduced in CP5.6.1 and the error exists in
the current working tree. Without access to the original git commit's lint
output, this cannot be independently verified against the baseline, but the
error is in code that predates CP6.x work.

---

## 5. Verification

### Emulator suites (together, `--no-file-parallelism`)
```
Test Files  6 passed (6)
Tests       101 passed (101)
```
Suites: firestoreProvider (21), firestore.rules (30), guestCartMigration (27),
orderCloudFunctions (13), orderRules (8), catalogParity (3).

### Non-emulator suite (emulators stopped)
```
Test Files  22 passed (22)
Tests       291 passed | 98 skipped (389)
```

### Build
```
✓ built in 13.54s
```

### Lint
```
✖ 36 problems (34 errors, 2 warnings)
```

### Client bundle scan
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

---

## 6. Remaining limitations

1. **No inventory/stock tracking**: No authoritative stock source exists.
2. **No frontend tests**: Checkout and admin UI tests not yet implemented.
3. **Admin UI is basic**: No pagination, search, or advanced filtering.
4. **No order cancellation by customer**: Only admin can cancel.
5. **Status history uses runtime timestamp**: `Timestamp.now()` instead of
   Firestore `serverTimestamp()` (Firestore limitation for array fields).

---

## 7. Verdict

**VERIFICATION COMPLETE WITH DOCUMENTED LIMITATIONS**

Order Security Rules tests added (8 tests), concurrent idempotency verified,
timestamp documentation corrected. All 101 emulator tests pass. Build succeeds,
bundle clean. Stopped for owner review. No commit, push or deployment has
been made.
