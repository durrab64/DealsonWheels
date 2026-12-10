# CP7.7C — Free-Tier Staging Infrastructure Setup

**Checkpoint:** CP7.7C
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-20
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment of Functions, no Hosting deployment, no commits, no
pushes, no `main` changes and no production Firestore writes were performed.
`.env.local` was not read or printed.

---

## 1. Preflight results

- Branch: `phase1/foundation` ✅
- HEAD: `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` ✅
- Staging project: `dealsonwheels-staging-92e55` ✅
- Production project: `dealsonwheels-92e55` (unchanged) ✅
- No billing account linked ✅ (Spark/no-cost plan)
- Firestore API enabled via Service Usage API ✅

---

## 2. Staging Firestore database

- Database ID: `(default)`
- Location: `asia-south1` (Mumbai)
- Type: `FIRESTORE_NATIVE`
- State: Active

Verified via Firestore REST API.

---

## 3. Firestore rules and indexes deployed to staging

- Rules: `firestore.rules` deployed successfully
- Indexes: `firestore.indexes.json` deployed successfully
- Target: `dealsonwheels-staging-92e55` (explicit `--project` flag)
- Production alias `default` unchanged

---

## 4. Cloud Functions region changes (local code only)

All six callable Functions updated to specify `region: 'asia-south1'`:

1. `createGuestCartClaim` — `functions/src/index.js`
2. `getGuestCartMigrationPreview` — `functions/src/index.js`
3. `confirmGuestCartMigration` — `functions/src/index.js`
4. `createOrder` — `functions/src/checkout.js`
5. `updateOrderStatus` — `functions/src/checkout.js`
6. `confirmPaymentCollection` — `functions/src/checkout.js`

Client-side code updated to use `getFunctions(app, 'asia-south1')`:
- `src/data/orderService.js`
- `src/pages/AdminOrdersPage.jsx`
- `src/pages/AdminOrderDetailPage.jsx`
- `src/data/guestCartClaim.js`

Test files updated:
- `src/data/orderCloudFunctions.test.js`
- `src/data/migration/guestCartMigration.functions.test.js`

**Cloud Functions were NOT deployed** (requires Blaze/billing).

---

## 5. Staging Authentication

- Auth provider configuration (Anonymous, Email/Password) requires Firebase
  Console access.
- CLI cannot enable auth providers programmatically.
- Status: **REQUIRES CONSOLE CONFIGURATION**

---

## 6. Tests and verification

### Emulator suites (together, `--no-file-parallelism`)
```
Test Files  6 passed (6)
Tests       101 passed (101)
```

### Non-emulator suite (emulators stopped)
```
Test Files  25 passed (25)
Tests       323 passed | 98 skipped (421)
```

### Build (production)
```
✓ built in 13.32s
```

### Build (staging)
```
✓ built in 11.60s
```

### Lint
```
✖ 34 problems (32 errors, 2 warnings)
```
At baseline.

### Client bundle scan
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

---

## 7. Classification

### COMPLETED AT NO COST
- Staging Firestore database created in `asia-south1`
- Firestore security rules deployed to staging
- Firestore indexes deployed to staging
- Cloud Functions region updated (local code only)
- Client-side code updated for region

### LOCALLY IMPLEMENTED AND TESTED
- All 6 emulator test suites pass (101 tests)
- All 25 non-emulator test files pass (323 tests)
- Production and staging builds succeed
- Lint at baseline (32 errors / 2 warnings)
- Bundle scan clean

### BLOCKED BY BILLING REQUIREMENT
- Cloud Functions deployment (requires Blaze plan)
- Cloud Functions cannot be deployed to staging without billing

### REMAINING OWNER ACTIONS
1. Enable Anonymous and Email/Password auth providers in Firebase Console
2. Configure Vercel preview environment variables with staging values
3. Bootstrap admin user in staging (after Auth is configured)
4. Configure App Check for staging domain
5. Decide whether to upgrade to Blaze for Functions deployment (owner's
   zero-cost policy currently prohibits this)

---

## 8. Files changed

### Modified
- `functions/src/index.js` — region: 'asia-south1' for 3 migration functions
- `functions/src/checkout.js` — region: 'asia-south1' for 3 order functions
- `src/data/orderService.js` — getFunctions(app, 'asia-south1')
- `src/pages/AdminOrdersPage.jsx` — getFunctions(app, 'asia-south1')
- `src/pages/AdminOrderDetailPage.jsx` — getFunctions(app, 'asia-south1')
- `src/data/guestCartClaim.js` — getFunctions(app, 'asia-south1')
- `src/data/orderCloudFunctions.test.js` — getFunctions(appRef, 'asia-south1')
- `src/data/migration/guestCartMigration.functions.test.js` — getFunctions(appRef, 'asia-south1')

---

## 9. Verdict

**STAGING INFRASTRUCTURE PREPARED (FREE TIER)**

Staging Firestore database created in `asia-south1`. Rules and indexes deployed.
All six Functions updated to `asia-south1` (local code only, not deployed).
No billing account linked. No paid features enabled. No production changes.

Cloud Functions deployment is blocked by the owner's zero-cost policy
(Functions require Blaze plan). All tests pass. Build succeeds. Bundle clean.

Stopped for owner review. No commit, push, or deployment performed.
