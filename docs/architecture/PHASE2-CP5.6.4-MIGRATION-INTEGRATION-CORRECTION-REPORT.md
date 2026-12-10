# CP5.6.4 — Correct A5 Migration Integration Test

**Checkpoint:** CP5.6.4 (builds on CP5.4, CP5.4.1, CP5.5, CP5.6, CP5.6.1, CP5.6.2, and CP5.6.3)
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-14
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Pre-edit verification and safety

- Confirmed the working repository clone, branch and HEAD above.
- Confirmed pre-existing modified/untracked paths from CP4–CP5.6.3 before
  editing. No reset, stash, clean or unrelated file overwrite was used.
- Source-only backup: `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-backup-cp5.6.3-migration-test.js`
  (backup of `guestCartMigration.functions.test.js` before CP5.6.4 edits).
- `functions/node_modules` remains ignored and untracked (0 files tracked by Git).

---

## 2. Part A — Correct A5 migration integration test

### Problem with previous A5 (CP5.6.3)

The previous CP5.6.3 A5 test simulated migration by directly bumping the
revision in the metadata document instead of executing the actual
`confirmGuestCartMigration` Cloud Function handler. This did not satisfy the
integration test requirement.

### Fix applied

Rewrote test A5 to use the actual `confirmGuestCartMigration` handler:

1. **Customer signs in and creates cart** via `cartProvider.saveCartItems`
   (revision 1).
2. **Captures `metaBefore.revision`** via `cartProvider.getCartMetadata`.
3. **Guest creates claim** via `prepareGuest` (existing helper).
4. **Customer signs back in** via `signInWithEmailAndPassword` (same user).
5. **Gets preview** via `fetchGuestCartMigrationPreview`.
6. **Confirms migration** via `confirmGuestCartMigration` (actual handler) →
   migration commits and increments the customer cart revision.
7. **Verifies migration incremented revision** via `cartProvider.getCartMetadata`.
8. **Attempts delayed client write** with `expectedRevision: metaBefore.revision`
   via `cartProvider.saveCartItems` → rejected with `stale-cart-revision`.
9. **Verifies merged cart intact**, guest cart cleaned up, claim consumed,
   audit record exists.

The actual `confirmGuestCartMigration` handler performs the revision update
via `toMetaDoc(customerUid, merge.items, currentCustomerRevision)` which
sets `revision: currentCustomerRevision + 1`.

### Key design decision

The customer who creates the cart and the customer who confirms the migration
must be the same user. Since `signInNewCustomer()` creates a new user each
time, the test stores the customer's email/password and uses
`signInWithEmailAndPassword` to sign back in after the guest creates the
claim.

This ensures the revision check works correctly: the migration runs as the
same customer who created the cart, so `currentCustomerRevision` is 1 (not
0), and the post-migration revision is 2 (1 + 1). The delayed write uses
`expectedRevision: 1` (the pre-migration revision), which is now different
from the post-migration revision (2), so the fence correctly rejects it.

---

## 3. Verification

### Emulator suites (together, `--no-file-parallelism`)

| Suite | Tests |
|-------|-------|
| Migration (`guestCartMigration.functions.test.js`) | 27 passed |
| Security Rules (`firestore.rules.test.js`) | 30 passed |
| Cart Provider (`firestoreProvider.emulator.test.js`) | 21 passed |
| **Combined** | **78 passed / 3 files** |

### Non-emulator suite (emulators stopped)

```
Test Files  20 passed (20)
Tests       288 passed | 78 skipped (366)
```

### Build

```
✓ built in 11.14s
```

Only the pre-existing chunk-size advisory (>500 kB).

### Lint

```
✖ 36 problems (34 errors, 2 warnings)
```

Baseline: 33 errors / 2 warnings. The 1 additional error is pre-existing in
`mockAsyncProvider.js:303:27` (`'uid' is defined but never used`).

### Client bundle inspection

Scanned all `dist/assets/*.js` for `firebase-admin`, `BEGIN PRIVATE KEY`,
`private_key`, `secretHash`, `service-account`, `guestCartClaims`:

```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

### Repository hygiene

- Branch `phase1/foundation`, HEAD `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
  (unchanged).
- `functions/node_modules` ignored and untracked (0 files tracked).
- No production project contacted; emulators used `--project demo-test`.
- No changes to `main`, no deployment, no production writes.

---

## 4. Changed files in CP5.6.4

Modified:

- `src/data/migration/guestCartMigration.functions.test.js` — rewrote test A5
  to use actual `confirmGuestCartMigration` handler instead of simulating
  migration by directly bumping the revision. Added `signInWithEmailAndPassword`
  import.
- Added `docs/architecture/PHASE2-CP5.6.4-MIGRATION-INTEGRATION-CORRECTION-REPORT.md`

---

## 5. Verdict

**READY WITH DOCUMENTED LIMITATIONS**

All implementation and verification complete. 78 emulator tests pass
(including corrected A5 migration integration test), 288 non-emulator tests
pass, build succeeds, bundle contains no Admin SDK/secrets. Stopped for
owner review. No commit, push or deployment has been made.
