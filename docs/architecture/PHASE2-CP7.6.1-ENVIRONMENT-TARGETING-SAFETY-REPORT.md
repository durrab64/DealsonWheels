# CP7.6.1 — Firebase Environment Targeting Safety

**Checkpoint:** CP7.6.1 (builds on CP7.6)
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-15
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Environment behavior changes

### `src/firebase/environment.js`

**Production mode:**
- Must use exactly `dealsonwheels-92e55`
- Rejects any other project ID (throws error)
- No silent acceptance of staging/arbitrary project IDs

**Staging mode:**
- Requires explicit staging project ID (fails closed if missing)
- Rejects production project ID
- No silent fallback

**Development mode:**
- Requires explicit project ID (fails closed if missing)
- No silent fallback to production

**Test mode:**
- Treated as development mode (Vite sets MODE='test')

**Emulator mode:**
- Any project ID accepted (demo-test default)
- Isolated and explicit

### `validateEnvironment()`
- Returns `{ valid: false, error }` for all invalid configurations
- Covers staging, production, development, and unknown modes

---

## 2. Vercel Preview build mode

### Build script
Added `build:staging` to `package.json`:
```
"build:staging": "vite build --mode staging"
```

### Vercel dashboard configuration required
- **Preview builds**: Set build command to `npm run build:staging`
- **Production builds**: Keep default `npm run build` (production mode)
- Preview env vars must include staging Firebase config
- Production env vars must include production Firebase config

---

## 3. Tests

### Environment tests: `src/firebase/environment.test.js`
17 tests, all passing. Covers:
- Production mode rejects staging/arbitrary project IDs
- Production mode accepts production project ID
- Staging mode rejects production project ID
- Staging mode fails when project ID missing
- Development mode fails when project ID missing
- Development mode accepts configured project ID
- Emulator mode isolation
- validateEnvironment for all modes

---

## 4. Verification

### Non-emulator suite (emulators stopped)
```
Test Files  25 passed (25)
Tests       312 passed | 98 skipped (410)
```

### Build (production)
```
✓ built in 11.63s
```

### Build (staging)
```
✓ built in 11.57s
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

## 5. Files changed

### Modified
- `src/firebase/environment.js` — hardened production/development mode handling
- `src/firebase/environment.test.js` — added 7 new tests
- `package.json` — added `build:staging` script

---

## 6. Remaining limitations

1. Vercel dashboard configuration must be set manually by owner.
2. Staging Firebase project must be created by owner.
3. App Check requires Console configuration.
4. No rate limiting implemented.
5. No monitoring configured.

---

## 7. Verdict

**ENVIRONMENT TARGETING SAFETY COMPLETE**

Production mode now rejects non-production project IDs. Development mode
fails closed when project ID is missing. Staging mode already had these
guards. Vercel build script added for staging mode. All 17 environment tests
pass. Build succeeds in both modes. Lint at baseline. Bundle clean.

Stopped for owner review. No commit, push, or deployment performed.
