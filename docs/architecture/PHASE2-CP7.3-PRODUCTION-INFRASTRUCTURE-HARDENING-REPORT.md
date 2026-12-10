# CP7.3.1 — Infrastructure Security Follow-up

**Checkpoint:** CP7.3.1 (builds on CP7.3)
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-15
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. App Check integration

- `src/firebase/appCheck.js` was created in CP7.3 but was not imported anywhere.
- **Fix:** Imported `initAppCheck` in `src/App.jsx` and called it in the `App`
  component. App Check initializes only when `VITE_APP_CHECK_SITE_KEY` is set
  and emulator mode is not active.
- Emulator mode: disabled (checks `VITE_FIRESTORE_EMULATOR_HOST`).
- Missing config: returns null without error.
- Status: **IMPLEMENTED, REQUIRES CONSOLE CONFIGURATION**

---

## 2. Admin bootstrap safety

- `scripts/bootstrap-admin.js` was created in CP7.3.
- **Improvements:**
  - Added Firebase project verification (checks `GCLOUD_PROJECT`/`GCP_PROJECT`
    against expected `dealsonwheels-92e55`).
  - Preserves existing custom claims while setting `admin: true`.
  - Requires explicit UID argument and operator confirmation.
  - Verifies user exists before changing claims.
  - Never prints credentials or sensitive values.
- Status: **IMPLEMENTED, NOT EXECUTED**

---

## 3. ESLint configuration

- Removed `scripts` from global ignores.
- Added Node environment globals for `scripts/**/*.js` files.
- Fixed `archive/` ignore (was causing 1 error from archived file).
- Lint count: **33 errors / 2 warnings** (back to original baseline).

---

## 4. Firestore index correctness

Verified both configured indexes against actual queries:

1. `orders` collection: `status ASC, createdAt DESC`
   - Supports: `AdminOrdersPage` filter query
   - `where('status', '==', statusFilter)` + `orderBy('createdAt', 'desc')`
   - ✅ Correct

2. `orders` collection: `customerUid ASC, createdAt DESC`
   - Supports: `OrderHistoryPage` query
   - `where('customerUid', '==', uid)` + `orderBy('createdAt', 'desc')`
   - ✅ Correct

No mismatches found. No changes made.

---

## 5. Verification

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
✓ built in 10.46s
```

### Lint
```
✖ 35 problems (33 errors, 2 warnings)
```
Back to original baseline of 33 errors / 2 warnings.

### Client bundle scan
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

---

## 6. Files changed

### Modified
- `src/App.jsx` — imported and called `initAppCheck()`
- `scripts/bootstrap-admin.js` — added project verification and claim preservation
- `eslint.config.js` — removed scripts from ignores, added Node globals, added archive ignore

---

## 7. Remaining limitations

1. **No inventory/stock tracking**: No authoritative stock source exists.
2. **No frontend tests for admin/customer order pages**: Only checkout tested.
3. **Admin UI is basic**: No pagination, search, or advanced filtering.
4. **App Check requires Console configuration**: Site key and domain registration.
5. **Rate limiting not implemented**: Documented as future work.
6. **Monitoring not configured**: Requires Google Cloud Console.

---

## 8. Verdict

**INFRASTRUCTURE FOLLOW-UP COMPLETE**

App Check integrated into app initialization, admin bootstrap hardened,
ESLint configured for Node scripts, lint back to original baseline (33/2).
All 101 emulator tests pass, 295 non-emulator tests pass, build succeeds,
bundle clean. Stopped for owner review. No commit, push or deployment
performed.
