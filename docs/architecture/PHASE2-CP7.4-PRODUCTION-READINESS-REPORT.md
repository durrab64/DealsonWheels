# CP7.4 — Production Readiness & Deployment Gate

**Checkpoint:** CP7.4
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-15
**Status:** Assessment complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Baseline and backup

- Branch: `phase1/foundation`
- HEAD: `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (unchanged)
- Working tree: 124+ modified/untracked files (all from CP4–CP7.3 work)
- Source-only backup: created outside repository

---

## 2. Verified implementation and test evidence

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
Tests       295 passed | 98 skipped (393)
```

### Build
```
✓ built in 11.57s
```

### Lint
```
✖ 35 problems (33 errors, 2 warnings)
```
At original baseline of 33 errors / 2 warnings.

### Client bundle scan
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

---

## 3. Firebase configuration findings

### .firebaserc
- Status: **IMPLEMENTED** (CP7.3)
- Project alias: `default` → `dealsonwheels-92e55`
- Verification: File exists and targets correct project

### firebase.json
- Status: **IMPLEMENTED**
- Firestore rules: `firestore.rules` ✅
- Firestore indexes: `firestore.indexes.json` ✅ (CP7.3)
- Functions source: `functions` ✅
- Emulator config: ports 8080/9099/5001 ✅

### Functions runtime
- Node 22, firebase-functions 6.1.0, firebase-admin 12.7.0
- Status: **VERIFIED** (compatible)

### Firestore indexes
- 2 composite indexes configured
- Match actual queries (AdminOrdersPage, OrderHistoryPage)
- Status: **IMPLEMENTED, LOCALLY VERIFIED**

### App Check
- Module: `src/firebase/appCheck.js` (CP7.3)
- Integrated: `src/App.jsx` (CP7.3.1)
- Activates only with `VITE_APP_CHECK_SITE_KEY`
- Emulator-safe
- Status: **IMPLEMENTED, REQUIRES CONSOLE CONFIGURATION**

### Rate limiting
- Status: **NOT IMPLEMENTED**
- Rationale: Would require additional Firestore writes per request, increasing
  cost and complexity. Existing auth + idempotency + transaction safety
  provides baseline protection.
- Recommendation: Implement in future checkpoint if abuse is observed.

---

## 4. Vercel and deployment readiness

### vercel.json
- SPA rewrite: `/(.*)` → `/index.html` ✅
- Status: **VERIFIED**

### Environment variables required (production)
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_APP_CHECK_SITE_KEY` (optional, for App Check)

### Environment variables that must NOT be set in production
- `VITE_FIRESTORE_EMULATOR_HOST`
- `VITE_FIRESTORE_EMULATOR_PORT`
- `VITE_FUNCTIONS_EMULATOR_HOST`
- `VITE_FUNCTIONS_EMULATOR_PORT`
- `VITE_USE_FIRESTORE_EMULATOR`

### Rollback
- Vercel supports instant rollback to previous deployment
- Firebase: redeploy previous rules/functions from Git history
- Risk: frontend/backend version mismatch

---

## 5. Security test coverage

| Area | Tests | Status |
|------|-------|--------|
| Cart rules | 30 | ✅ Passing |
| Guest migration | 27 | ✅ Passing |
| Order Cloud Functions | 13 | ✅ Passing |
| Order Security Rules | 8 | ✅ Passing |
| Catalog parity | 3 | ✅ Passing |
| Checkout frontend | 4 | ✅ Passing |

### Verified security controls
- Firestore default-deny: ✅
- Customer UID isolation: ✅
- Admin custom-claim enforcement: ✅
- Guest claim expiry/replay protection: ✅
- Order creation authorization: ✅
- Order status/payment authorization: ✅
- Idempotency isolation: ✅
- Revision fencing: ✅
- Price resolution server-side: ✅

---

## 6. Business and operational limitations

### Technical deployment readiness: PARTIAL
The technical infrastructure is ready for a controlled deployment, but
several production configuration steps require manual Console actions.

### Business launch readiness: NOT READY
Unresolved business decisions:
1. Shipping/delivery charges (free or charged?)
2. Tax policy
3. Delivery timeframes
4. Return/refund policy
5. Customer support contact
6. COD collection process

### Classification
- **Technical blockers**: App Check Console setup, Auth authorized domains,
  Firestore index deployment, admin bootstrap execution, monitoring setup
- **Business blockers**: Shipping, tax, delivery timeframes, returns, support

---

## 7. Manual Console actions required

1. Firebase Console → App Check: Register web app with reCAPTCHA v3
2. Firebase Console → Authentication: Add production domain to authorized domains
3. Firebase Console → Functions: Enable App Check enforcement (after verification)
4. Google Cloud Console → Monitoring: Create alert policies
5. Vercel Dashboard: Set production environment variables
6. Run `scripts/bootstrap-admin.js` with service account credentials

---

## 8. Rollback procedure

1. **Frontend (Vercel)**: Instant rollback to previous deployment via dashboard
2. **Firestore rules**: Redeploy previous version from Git
3. **Cloud Functions**: Redeploy previous version from Git
4. **Compatibility**: Deploy backend first, then frontend. Ensure API
   compatibility between versions.

---

## 9. GO / NO-GO verdict

### Verdict: NO-GO

**Reasons:**
1. App Check not configured in Firebase Console (requires manual action)
2. Firestore indexes not deployed (requires `firebase deploy`)
3. Admin user not bootstrapped (requires service account + manual execution)
4. Monitoring/alerting not configured
5. Business decisions unresolved (shipping, tax, delivery, returns, support)
6. No production smoke test plan executed

**What IS ready:**
- Application code and tests (101 emulator + 295 non-emulator)
- Security rules and Cloud Functions
- Firebase configuration files (.firebaserc, firebase.json, firestore.indexes.json)
- App Check module (needs Console activation)
- Admin bootstrap script (needs execution)
- Vercel SPA routing

**Next steps for GO:**
1. Complete manual Console actions (App Check, Auth domains, monitoring)
2. Deploy Firestore rules and indexes to production
3. Deploy Cloud Functions to production
4. Bootstrap first admin user
5. Configure Vercel production environment
6. Deploy frontend to Vercel preview
7. Run smoke tests on preview
8. Deploy to production
9. Monitor and verify

---

## 10. Classification summary

| Item | Classification |
|------|---------------|
| Application code | IMPLEMENTED AND VERIFIED |
| Security rules | IMPLEMENTED AND VERIFIED |
| Cloud Functions | IMPLEMENTED AND VERIFIED |
| Firestore indexes config | IMPLEMENTED, LOCALLY VERIFIED |
| App Check module | IMPLEMENTED, REQUIRES CONSOLE CONFIGURATION |
| .firebaserc | IMPLEMENTED |
| Admin bootstrap script | IMPLEMENTED, REQUIRES OWNER APPROVAL |
| Rate limiting | NOT IMPLEMENTED |
| Monitoring/alerting | NOT IMPLEMENTED |
| Shipping/tax/delivery policy | REQUIRES OWNER DECISION |
| Production deployment | NOT VERIFIED |

---

**Stop for owner review. No production deployment, Firebase deployment, index
deployment, App Check enforcement, admin bootstrap execution, commit, or push
has been performed.**
