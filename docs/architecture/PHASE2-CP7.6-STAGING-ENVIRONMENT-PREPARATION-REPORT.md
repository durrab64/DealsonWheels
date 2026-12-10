# CP7.6 — Firebase Staging Environment Preparation

**Checkpoint:** CP7.6
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-15
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Environment separation architecture

### New module: `src/firebase/environment.js`

Provides:
- `PRODUCTION_PROJECT_ID` constant (`dealsonwheels-92e55`)
- `getEnvironmentMode()` — returns Vite mode (development/staging/production)
- `isEmulatorMode()` — checks emulator env vars
- `getFirebaseProjectId()` — returns project ID with safety guards:
  - Emulator mode: returns configured or `demo-test`
  - Staging mode: requires explicit staging project ID, rejects production ID
  - Production mode: uses configured project ID
  - Development mode: uses configured or production default
- `validateEnvironment()` — validates environment configuration

### Safety guards
- Staging mode throws if project ID is missing
- Staging mode throws if project ID equals production ID
- No silent fallback from staging to production
- Emulator mode is explicit and isolated

### Integration
- `src/firebase/config.js` updated to use `getFirebaseProjectId()` instead of
  reading `VITE_FIREBASE_PROJECT_ID` directly

---

## 2. Example environment files

- `.env.staging.example` — placeholder values for staging
- `.env.production.example` — placeholder values for production (project ID
  pre-filled as `dealsonwheels-92e55`)

Both contain placeholder values only. No secrets committed.

---

## 3. Firebase CLI targeting

- `.firebaserc` already targets `dealsonwheels-92e55` (from CP7.3)
- Staging alias command documented: `firebase use --add` (after project creation)
- All future Firebase CLI commands should use explicit `--project` flag
- No deployment commands executed

---

## 4. Staging isolation safeguards

- Staging requires explicit project ID (fails closed if missing)
- Staging rejects production project ID
- No silent fallback
- Emulator mode isolated
- Rules, indexes, Functions all deployable to staging independently

---

## 5. Vercel preview configuration

### Required staging env vars
- `VITE_FIREBASE_API_KEY` (staging)
- `VITE_FIREBASE_AUTH_DOMAIN` (staging)
- `VITE_FIREBASE_PROJECT_ID` (staging project, NOT production)
- `VITE_FIREBASE_STORAGE_BUCKET` (staging)
- `VITE_FIREBASE_MESSAGING_SENDER_ID` (staging)
- `VITE_FIREBASE_APP_ID` (staging)
- `VITE_APP_CHECK_SITE_KEY` (staging)

### Must NOT be set in staging/production
- `VITE_FIRESTORE_EMULATOR_HOST`
- `VITE_FUNCTIONS_EMULATOR_HOST`
- `VITE_USE_FIRESTORE_EMULATOR`

### Staging vs production
Recommend separate Firebase staging project to avoid preview activity
affecting production data.

---

## 6. Checkout safety

No changes made to checkout. Existing behavior:
- PKR integer paisa
- Server-side price resolution
- Subtotal-only (no tax/shipping)
- COD only
- Cart cleared only after success

---

## 7. Verification

### Environment tests
```
Test Files  1 passed (1)
Tests       10 passed (10)
```

### Emulator suites (together, `--no-file-parallelism`)
```
Test Files  6 passed (6)
Tests       101 passed (101)
```

### Non-emulator suite (emulators stopped)
```
Test Files  23 passed (23)
Tests       305 passed | 98 skipped (403)
```

### Build
```
✓ built in 12.18s
```

### Lint
```
✖ 35 problems (33 errors, 2 warnings)
```
At original baseline.

### Client bundle scan
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

---

## 8. Remaining manual steps for owner

1. Create Firebase staging project in Console
2. Add staging alias: `firebase use --add`
3. Configure Vercel preview env vars with staging values
4. Bootstrap admin in staging (after project creation)
5. Configure App Check for staging domain
6. Run smoke tests on preview

---

## 9. Verdict

**STAGING PREPARATION COMPLETE**

Environment separation module implemented and tested. Example env files
created. Safety guards prevent accidental production targeting. All tests
pass. Build succeeds. Bundle clean. Stopped for owner review. No commit,
push or deployment performed.
