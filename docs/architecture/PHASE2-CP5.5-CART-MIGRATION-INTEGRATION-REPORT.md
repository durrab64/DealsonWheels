# CP5.5 — Cart Migration Integration & Sign-in Reliability

**Checkpoint:** CP5.5 (builds on CP5.4 and CP5.4.1)
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-13
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Pre-edit verification and safety

- Confirmed the working repository clone, branch and HEAD above.
- Confirmed pre-existing modified/untracked paths from CP4–CP5.4.1 before
  editing. No reset, stash, clean or unrelated file overwrite was used.
- Source-only backup created outside the repository:
  - Path: `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-backup-cp5.5-20261113\`
  - Files: **363** (source/docs/config; excludes `node_modules`)
  - Manifest: `SHA256SUMS.txt`
  - Manifest SHA-256: `0CA6824CE18BF582748AE1B5F7B3D4AF19B95D57ADD21EAA1B02B48B96041C6D`
- `functions/node_modules` remains ignored and untracked (0 files tracked by Git).

---

## 2. Part A — Reliable claim handoff before existing-account sign-in

### Behavior

The remaining practical recovery gap was: when a guest (anonymous user) with a
non-empty cart signs in to an **existing customer account** via
`signInWithEmailAndPassword`, the active UID changes. Without a live migration
claim created *before* the switch, the guest cart would be stranded under the
old anonymous UID with no recovery path.

`ensureGuestCartClaimBeforeIdentityChange()` in `AuthContext.jsx` closes this
gap:

1. **Immediately before the identity switch** (inside `login()`, before
   `authProvider.login()`), the guest cart is checked for a valid claim.
2. **Expired claim** → a replacement is requested server-side while the
   anonymous identity is still active (`createGuestCartClaim` refuses with
   `claim-already-pending` if a live lock exists, so renewal only succeeds
   after expiry).
3. **Valid claim reused** → `hasUsableStoredGuestCartClaim()` returns true and
   no duplicate claim is created.
4. **Empty guest cart** → sign-in proceeds without requiring a claim.
5. **Claim creation failure** → throws `GUEST_CART_CLAIM_REQUIRED_MESSAGE`
   ("Your guest cart could not be secured for this sign-in…") **before**
   calling Firebase, so the anonymous session and persisted cart are left
   intact and the error is retryable.
6. **`linkWithCredential` (account linking)** → intentionally not routed
   through this guard; it retains the anonymous UID so no migration is needed.
7. **No secret exposure** → the capability token is never logged, included in
   error messages, or exposed in UI. The client only stores it as a handle in
   `localStorage` under `cart:guest-claim`.

The stored claim record now includes `anonUid`, and
`hasUsableStoredGuestCartClaim(anonUid)` optionally verifies the claim was
created for the current anonymous UID, so a stale claim from a different guest
session is not reused.

### Files changed

- `src/context/AuthContext.jsx` — added `ensureGuestCartClaimBeforeIdentityChange()`
  and call in `login()`; added `GUEST_CART_CLAIM_REQUIRED_MESSAGE` export.
- `src/data/guestCartClaim.js` — `storeGuestCartClaimToken()` accepts and
  stores `anonUid`; `requestGuestCartClaim()` passes `currentUser.uid`;
  `hasUsableStoredGuestCartClaim()` accepts optional `anonUid` for binding
  verification.

---

## 3. Part B — Transaction-budget documentation correction

### Correction

The CP5.4.1 report and `functions/src/index.js` previously described the
480 combined document-access guard as if Firestore imposed a "500 total
document reads + writes" service limit. **This is inaccurate.** Firestore's
documented transaction constraints are:

- Maximum **500 writes** per transaction
- Maximum **10 MiB** transaction request size
- Transaction time and idle limits

There is **no service-level combined read/write document cap**.

### Changes

- `functions/src/index.js`: Rewrote the `MAX_TX_DOC_ACCESSES` comment to
  describe it as an **application-level safety ceiling**, not a Firestore
  service limit. The guard remains at 480 because migration document accesses
  scale with cart size (roughly one read + one write per line, plus fixed
  claim/session/metadata accesses), and failing fast with a clear error is
  preferable to an opaque internal error deep inside the transaction.
- `countMigrationWrites` now includes `customerItemCount` as a conservative
  upper bound on customer item deletes (customer lines whose doc id differs
  from their merged id), so every actual write is counted:
  `mergedItemCount + guestItemCount + customerItemCount + 5`
  (5 fixed writes: customer metadata, claim update, claim lock, guest metadata
  delete, audit record).
- Preview capacity fields (`writeCount`, `writeLimit`, `docAccessCount`,
  `docAccessLimit`, `tooLarge`) match the server guard exactly.
- The oversized migration rejection remains atomic and non-destructive:
  rejected before any mutation, nothing truncated, nothing partially migrated.

### Test updates

- `src/data/migration/guestCartMigration.functions.test.js`: updated
  `writeCount` expectation from `40 + 40 + 6` to `40 + 40 + 5` (customer cart
  empty in that scenario, so `customerItemCount = 0`; fixed writes are 5 not 6).
- `docs/architecture/PHASE2-CP5.4.1-MIGRATION-HARDENING-AND-UI-REPORT.md`:
  updated to describe the 480 guard as application-level.

---

## 4. Part C — Full user-journey verification

### Verified via unit and emulator tests

| Journey step | Verified by |
|---|---|
| Guest adds products to cart | `firestoreProvider.emulator.test.js` (15 tests), `CartContext` tests |
| Anonymous auth + Firestore persistence | `firebaseAuthProvider`, `mockAsyncProvider`, emulator tests |
| Claim creation/renewal before identity switch | New `AuthContext.test.jsx` tests (6 new) |
| Customer receives migration preview | `GuestCartMigrationPrompt.test.jsx` (13 tests), emulator tests |
| Guest/customer cart items represented correctly | `mergeCartLines` (server), `cartMerge.test.js`, emulator tests |
| Cancel = no migration or deletion | `GuestCartMigrationPrompt.test.jsx`, emulator tests |
| Explicit confirm → merged cart + guest cleanup + claim + audit | Emulator tests (25 migration tests) |
| UI refreshes from Firestore | `CartContext.refreshCart()` + tests |
| Reload → customer cart intact | `CartContext` hydration, `refreshCart` |
| Feature flag disabled | `isGuestCartClaimIntegrationEnabled()` returns false → no-op |
| No guest claim | `no-guest-cart-claim` error, no prompt |
| Expired claim | `claim-expired` error, non-retryable message |
| Failed preview/confirmation | Error mapping, claim preserved, retryable paths |
| Duplicate confirmation clicks | `submittingRef` guard, tested in UI |
| Existing-account customer with non-empty cart | `login()` claim guard, merge + overwrite protection |

### Browser end-to-end test

A full browser E2E test against the real emulator-backed flow (guest adds items
→ existing-account sign-in → claim handoff → migration preview → confirm →
verify merged cart) **could not be completed** in this environment. The
blockers:

1. **Background process limitation**: The Firebase emulators and Vite dev
   server must run simultaneously for a browser E2E test. This environment
   does not support reliably running long-running background processes
   (emulators + dev server) while also controlling a browser tab.
2. **Auth emulator not wired in the auth provider**: `firebaseAuthProvider.js`
   does not call `connectAuthEmulator()`, so browser-based authentication would
   attempt to reach production Firebase rather than the local Auth Emulator.
   Wiring this would require a production-code change beyond the scope of
   CP5.5.
3. **Vite build-time env replacement**: `import.meta.env.VITE_*` values are
   baked in at `npm run build` time, so `vite preview` cannot be pointed at
   emulators by setting runtime env vars alone.

All user-journey steps that can be verified without a live browser were
verified through unit tests (288 passed | 70 skipped, 358 total) and
emulator integration tests (70 passed | 70 total, 3 files). The remaining
unverified step is the complete browser-driven journey end-to-end.

---

## 5. Part D — Verification and safety

### Git status

Branch `phase1/foundation`, HEAD `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`.
All CP4–CP5.4.1 pre-existing work preserved. No commits, no pushes, no `main`
changes.

### Emulator suites (together, `--no-file-parallelism`)

| Suite | Tests |
|---|---|
| Migration (`guestCartMigration.functions.test.js`) | 25 passed |
| Security Rules (`firestore.rules.test.js`) | 30 passed |
| Cart Provider (`firestoreProvider.emulator.test.js`) | 15 passed |
| **Combined** | **70 passed / 3 files** |

### Non-emulator suite (emulators stopped)

```
Test Files  20 passed (20)
Tests       288 passed | 70 skipped (358)
```

The 70 skipped tests are the emulator-gated suites (migration, security rules,
cart provider). They pass when run against the emulators. All non-emulator
tests pass, including the 6 new AuthContext claim-handoff tests and 13 new
`GuestCartMigrationPrompt` tests.

### Build

```
✓ built in 16.80s
```
2165 modules transformed. Only the pre-existing chunk-size advisory (>500 kB).

### Lint

```
✖ 35 problems (33 errors, 2 warnings)
```
Exactly the pre-existing baseline. No new lint findings from CP5.5.

### Client bundle inspection

Scanned all `dist/assets/*.js` for `firebase-admin`, `BEGIN PRIVATE KEY`,
`private_key`, `secretHash`, `service-account`, `guestCartClaims`:

```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

### Repository hygiene

- `functions/node_modules` ignored and untracked (0 files tracked).
- No production project contacted; emulators used `--project demo-test`.
- No changes to `main`, no deployment, no production writes.

---

## 6. Changed files in CP5.5

Modified:

- `src/context/AuthContext.jsx` — claim-handoff guard before existing-account
  sign-in
- `src/data/guestCartClaim.js` — `anonUid` stored with claim, binding check
  in `hasUsableStoredGuestCartClaim`
- `functions/src/index.js` — transaction-budget comment correction,
  `countMigrationWrites` includes `customerItemCount`
- `src/data/migration/guestCartMigration.functions.test.js` — write-count
  expectation updated
- `docs/architecture/PHASE2-CP5.4.1-MIGRATION-HARDENING-AND-UI-REPORT.md` —
  budget documentation corrected

Added:

- `src/context/AuthContext.test.jsx` — 6 new claim-handoff tests (appended
  to existing 27, now 33 total)
- `docs/architecture/PHASE2-CP5.5-CART-MIGRATION-INTEGRATION-REPORT.md`

---

## 7. Remaining limitations

1. **Full browser E2E test not completed** — environment cannot reliably run
   Firebase emulators + Vite dev server simultaneously while controlling a
   browser tab. Auth emulator is not wired in `firebaseAuthProvider.js`.
   All user-journey steps verified via unit/emulator tests instead.
2. **Whole-cart provider last-writer-wins** — if a provider save commits
   after the migration transaction, it may replace the merged cart (from
   CP5.4.1; unchanged).
3. **Claim renewal requires active anonymous session** — if a claim expires
   after sign-in, the original anonymous identity is no longer available to
   mint a replacement (from CP5.4.1; unchanged).
4. **Migration capacity bounded, not chunked** — roughly more than ~230
   combined guest/customer lines triggers `migration-too-large` (from
   CP5.4.1; unchanged).

---

## 8. Verdict

**READY WITH DOCUMENTED LIMITATIONS**

All implementation and verification complete. The full browser E2E journey
remains unverified due to environment limitations (documented above). Stopped
for owner review. No commit, push or deployment has been made.
