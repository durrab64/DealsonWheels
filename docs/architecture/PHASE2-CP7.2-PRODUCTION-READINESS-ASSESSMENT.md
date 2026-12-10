# CP7.2 — Production Readiness Assessment

**Checkpoint:** CP7.2
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-15
**Status:** Assessment complete, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Executive summary and readiness verdict

**Verdict: BLOCKED**

The application has a solid technical foundation with comprehensive emulator
testing (101 emulator tests, 295 non-emulator tests), working COD checkout,
guest cart migration, and admin order management. However, several
production-readiness gaps must be addressed before a controlled production
release:

**Blocking issues:**
1. No `.firebaserc` file — Firebase project targeting is not configured.
2. No App Check — publicly callable Cloud Functions are unprotected against
   abuse.
3. No Firestore indexes configuration — composite queries may fail in
   production.
4. No Storage rules — if file uploads are needed, rules are missing.
5. No admin UI for order management beyond basic list/detail.
6. No monitoring or alerting configuration.
7. No rollback plan tested.

**High-priority issues:**
1. Lint baseline has 34 errors / 2 warnings (above the 33/2 baseline).
2. No App Check enforcement on callable functions.
3. Firebase Web API key domain restrictions not verified.
4. No rate limiting on publicly callable functions.
5. No production smoke test plan.

---

## 2. Repository baseline and working-tree status

- Branch: `phase1/foundation`
- HEAD: `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (unchanged)
- Modified files: 30+ (all from CP4–CP7.1 work)
- Untracked files: 50+ (reports, functions, tests, etc.)
- `functions/node_modules` ignored and untracked

---

## 3. Implemented versus configured Firebase services

### Implemented (code exists)
| Service | Status |
|---------|--------|
| Firebase Auth (email/password, anonymous) | ✅ Implemented |
| Firestore (cart, orders, migration claims) | ✅ Implemented |
| Cloud Functions (migration, checkout, admin) | ✅ Implemented |
| Firestore Security Rules | ✅ Implemented |
| Firebase Emulators (local dev/test) | ✅ Configured |

### Configured for deployment
| Service | Status |
|---------|--------|
| `firebase.json` | ✅ Exists (firestore rules + functions source) |
| `.firebaserc` | ❌ Missing |
| Firestore indexes | ❌ Not configured |
| Storage rules | ❌ Not configured (no Storage usage) |
| App Check | ❌ Not implemented |
| Hosting (Vercel) | ✅ `vercel.json` exists |

### Not implemented
- Firebase Storage (no file uploads)
- Firebase Messaging (no push notifications)
- Firebase Analytics
- Firebase Remote Config
- Firebase Performance Monitoring

---

## 4. Firebase configuration findings

### F1: Missing `.firebaserc` (BLOCKER)
No `.firebaserc` file exists. Firebase CLI cannot determine the default
project. Deployment commands require `--project` flag. This is a
configuration gap that must be resolved before deployment.

### F2: No Firestore indexes configured (HIGH)
`firebase.json` does not specify an indexes file. The migration and order
queries may require composite indexes in production. Emulator tests pass
without indexes, but production queries with `where` + `orderBy` on
different fields will fail without proper indexes.

### F3: Emulator/production separation (VERIFIED)
- Emulator host/port are set via `VITE_*` env vars.
- Production config uses `VITE_FIREBASE_*` env vars.
- The code checks `VITE_FIRESTORE_EMULATOR_HOST` and
  `VITE_FUNCTIONS_EMULATOR_HOST` to decide emulator vs production.
- Risk: If emulator env vars are accidentally set in production, the app
  would connect to a non-existent emulator. Mitigation: ensure production
  env vars don't include emulator hosts.

### F4: Functions runtime compatibility (VERIFIED)
- `functions/package.json` specifies Node 22.
- `firebase-functions` v6.1.0, `firebase-admin` v12.7.0.
- Node 22 is supported by Firebase Functions.
- No compatibility issues identified.

### F5: Secrets handling (VERIFIED)
- All Firebase client config uses `VITE_*` prefix (public, safe).
- No Admin SDK credentials in client code.
- Cloud Functions use `admin.initializeApp()` (uses default service account
  in production).
- No secrets in client bundle (verified by bundle scan).

---

## 5. Security findings with severity

### Verified controls (emulator-tested)
| Control | Status | Evidence |
|---------|--------|----------|
| Firestore default-deny | ✅ Verified | Rules test suite (30 tests) |
| Customer UID isolation (carts) | ✅ Verified | Rules tests |
| Customer UID isolation (orders) | ✅ Verified | orderRules.test.js (8 tests) |
| Admin custom-claim enforcement | ✅ Verified | orderCloudFunctions tests |
| Guest claim expiry/replay protection | ✅ Verified | Migration tests (27 tests) |
| Order creation authorization | ✅ Verified | Cloud Function tests |
| Order status/payment authorization | ✅ Verified | Cloud Function tests |
| Idempotency isolation | ✅ Verified | Concurrent test |
| Revision fencing | ✅ Verified | CP5.6 tests |

### Configuration not yet enabled
| Control | Status | Severity |
|---------|--------|----------|
| App Check | ❌ Not implemented | HIGH |
| Firebase Auth authorized domains | ⚠️ Not verified | MEDIUM |
| Rate limiting on callable functions | ❌ Not implemented | MEDIUM |
| CORS restrictions | ⚠️ Default (callable functions handle CORS) | LOW |

### Untested assumptions
| Assumption | Risk | Severity |
|------------|------|----------|
| Admin custom claims are set correctly in production | Admin access could fail | HIGH |
| Firebase project has proper IAM roles | Deployment could fail | MEDIUM |
| Firestore rules deploy without errors | Rules might not apply | MEDIUM |

### Recommendations
1. Enable App Check before production (HIGH).
2. Configure authorized domains for Firebase Auth (MEDIUM).
3. Add rate limiting to publicly callable functions (MEDIUM).
4. Create `.firebaserc` with project alias (BLOCKER).
5. Configure Firestore indexes (HIGH).

---

## 6. Hosting and environment findings

### Vercel configuration
- `vercel.json`: SPA rewrite rule (`/(.*)` → `/index.html`) — ✅ Correct
- `vite.config.js`: Standard React plugin, no special config
- Environment variables: `VITE_FIREBASE_*` (public, safe), `VITE_CART_PROVIDER`,
  `VITE_GUEST_CART_CLAIMS`, `VITE_USE_FIRESTORE_EMULATOR`,
  `VITE_FIRESTORE_EMULATOR_*`, `VITE_FUNCTIONS_EMULATOR_*`

### Findings

#### H1: No `.env.production` or `.env.preview` files (MEDIUM)
Environment separation relies on Vercel dashboard configuration. No
committed environment files exist. This is standard practice but requires
careful Vercel configuration.

#### H2: Emulator env vars in production (LOW risk, MEDIUM impact)
If `VITE_FIRESTORE_EMULATOR_HOST` or `VITE_FUNCTIONS_EMULATOR_HOST` are
set in Vercel production env, the app would try to connect to a
non-existent emulator. Mitigation: ensure these are NOT set in production.

#### H3: No App Check (HIGH)
Firebase App Check is not implemented. Without it, the publicly callable
Cloud Functions can be invoked by any client. While authentication is
required, abuse protection is limited.

#### H4: Firebase Auth authorized domains (MEDIUM)
The production domain must be added to Firebase Auth authorized domains.
This is a manual configuration step not documented in the repo.

---

## 7. Customer purchase and business-policy gaps

### Technical gaps
1. **No inventory/stock tracking**: Orders are created without checking
   stock. Products may be oversold.
2. **No customer cancellation**: Only admin can cancel orders.
3. **No payment gateway**: COD only. Online payment not implemented.
4. **No order notifications**: No email/SMS confirmation to customers.
5. **No shipping/delivery tracking**: No tracking numbers or carrier integration.

### Business decisions required (not technical blockers)
1. **Shipping/delivery charges**: Currently no shipping charges are applied.
   Owner must decide if delivery is free or charged.
2. **Tax policy**: No tax is calculated. Owner must decide tax handling.
3. **Delivery timeframes**: No delivery estimates are shown.
4. **Return/refund policy**: Not implemented.
5. **Customer support contact**: No support information in the app.
6. **COD collection process**: How does the delivery person collect and
   confirm payment? Currently only admin can confirm collection.

### Technical vs business distinction
- **Technical blockers**: App Check, `.firebaserc`, Firestore indexes, rate
  limiting, monitoring.
- **Business decisions that can be postponed**: Shipping charges, tax,
  delivery timeframes, return policy, support contact info.

---

## 8. Production deployment prerequisites

1. Create `.firebaserc` with project alias.
2. Configure Firestore indexes file and add to `firebase.json`.
3. Set up App Check (reCAPTCHA v3 or similar).
4. Configure Firebase Auth authorized domains.
5. Set Vercel production environment variables.
6. Ensure emulator env vars are NOT set in production.
7. Configure monitoring and alerting.
8. Create admin user with custom claim in production.
9. Test deployment in a staging/preview environment first.

---

## 9. Ordered deployment plan

| Step | Action | Prerequisites | Risk | Owner Approval |
|------|--------|---------------|------|----------------|
| 1 | Verify Firebase project and IAM | Firebase CLI access | Low | Yes |
| 2 | Create `.firebaserc` | Project ID | Low | Yes |
| 3 | Configure Firestore indexes | Query analysis | Medium | Yes |
| 4 | Deploy Firestore rules | Rules tested | Medium | Yes |
| 5 | Deploy Cloud Functions | Functions tested | Medium | Yes |
| 6 | Configure App Check | App Check setup | Medium | Yes |
| 7 | Configure Auth authorized domains | Domain verified | Low | Yes |
| 8 | Configure Vercel env vars | Firebase config values | Low | Yes |
| 9 | Deploy to Vercel preview | All above | Medium | Yes |
| 10 | Run smoke tests on preview | Preview deployed | Low | Yes |
| 11 | Deploy to Vercel production | Smoke tests pass | High | Yes |
| 12 | Monitor and verify | Production deployed | Medium | Yes |

Each step requires explicit owner approval before execution.

---

## 10. Rollback strategy

### Firestore rules rollback
- Redeploy previous rules version from Git history.
- Risk: Rules are applied immediately; no rollback window.

### Cloud Functions rollback
- Redeploy previous function version.
- Risk: Function cold starts may cause temporary errors.

### Frontend rollback
- Vercel supports instant rollback to previous deployment.
- Risk: Frontend/backend version mismatch. Ensure API compatibility.

### Compatibility concerns
- Frontend must be compatible with deployed backend version.
- If backend changes are not backward-compatible, frontend must be updated
  simultaneously.
- Recommend: deploy backend first, then frontend, or use feature flags.

---

## 11. Owner decisions required

1. **Firebase project**: Which Firebase project to use for production?
2. **App Check**: Enable App Check? Which provider (reCAPTCHA v3)?
3. **Shipping charges**: Free delivery or charged?
4. **Tax policy**: Calculate and display tax?
5. **Delivery timeframes**: Show estimated delivery dates?
6. **Return/refund policy**: Implement returns?
7. **Customer support**: Add contact information?
8. **COD collection process**: How does admin confirm payment collection?
9. **Admin user creation**: How to create the first admin user in production?
10. **Monitoring**: Which monitoring/alerting service to use?

---

## 12. Exact test results

### Emulator suites (together, `--no-file-parallelism`)
```
Test Files  6 passed (6)
Tests       101 passed (101)
```

### Non-emulator suite (emulators stopped)
```
Test Files  22 passed (22)
Tests       295 passed | 98 skipped (393)
```

### Build
```
✓ built in 12.35s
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

## 13. Client bundle security scan

Scanned all `dist/assets/*.js` for `firebase-admin`, `BEGIN PRIVATE KEY`,
`private_key`, `secretHash`, `service-account`, `guestCartClaims`:

```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

---

## 14. Backup SHA-256

No new backup created for this assessment checkpoint (read-only assessment).
Previous backups available at:
- `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-backup-cp5.6.3-migration-test.js`

---

## 15. Final Git status

Branch: `phase1/foundation`
HEAD: `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`

Working tree: 115+ modified/untracked files (all from CP4–CP7.1 work).
No commits, pushes or deployments performed.

---

## Verdict

**BLOCKED**

The application is not ready for production deployment. Critical gaps include:
missing `.firebaserc`, no App Check, no Firestore indexes, no monitoring,
and unresolved business decisions. The technical foundation is solid with
comprehensive test coverage, but production infrastructure configuration
and security hardening are required before release.
