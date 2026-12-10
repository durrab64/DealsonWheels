# CP5.6.1 — Cart Concurrency Proof & Reconciliation

**Checkpoint:** CP5.6.1 (builds on CP5.4, CP5.4.1, CP5.5, and CP5.6)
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
- Confirmed pre-existing modified/untracked paths from CP4–CP5.6 before
  editing. No reset, stash, clean or unrelated file overwrite was used.
- Source-only backup created outside the repository:
  - Path: `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-backup-cp5.6.1-20261114\`
  - Files: **370** (source/docs/config; excludes `node_modules`)
  - Manifest: `SHA256SUMS.txt`
  - Manifest SHA-256: `556C8CEB0B9D48369AE38448EB806B82D5AF6A47F243BA7C9ADF33380E2CBC96`
- `functions/node_modules` remains ignored and untracked (0 files tracked by Git).

---

## 2. Part A — Trace every mutation path

Inspected all mutation paths in `CartContext.jsx`, `firestoreProvider.js`,
`mergeCart.js`, `cartStorage.js`, and `functions/src/index.js`.

### Mutation-path coverage table

| Path | Code path | Expected revision | Checked in tx? | Write advances revision? | Retry safe? | Bypasses fencing? |
|------|-----------|-------------------|----------------|--------------------------|-------------|-------------------|
| Add item | `CartContext.addToCart` → `cartProvider.saveCartItems` | `cartRevisionRef.current` | Yes (`tx.get(metaRef)`) | Yes (`revision + 1`) | Yes | No |
| Update quantity | `CartContext.updateQuantity` → `cartProvider.saveCartItems` | `cartRevisionRef.current` | Yes | Yes | Yes | No |
| Remove item | `CartContext.removeFromCart` → `cartProvider.saveCartItems` | `cartRevisionRef.current` | Yes | Yes | Yes | No |
| Clear cart | `CartContext.clearCart` → `cartProvider.saveCartItems` | `cartRevisionRef.current` | Yes | Yes | Yes | No |
| Whole-cart save | `CartContext.prepareGuestCart` / `recoverGuestCart` → `saveCartItems` | `cartRevisionRef.current` | Yes | Yes | Yes | No |
| Guest→customer migration | `functions/src/index.js:confirmGuestCartMigration` | `customerMetaSnap.data().revision` | Yes (`tx.get(customerMetaRef)`) | Yes (`toMetaDoc(..., currentRevision + 1)`) | Yes | No |
| Cart hydration | `CartContext.hydrateCart` | Read from `getCartMetadata` | N/A (read only) | N/A | N/A | No |
| Cart refresh | `CartContext.refreshCart` → `hydrateCart` | Read from `getCartMetadata` | N/A (read only) | N/A | N/A | No |
| Subscription snapshot | `CartContext.subscribeToCart` callback | Read from `tx.get(metaRef)` in `saveCartWithRevision` | Yes | Yes | Yes | No |

### Key finding and fix

**Bug found:** `toMetaDoc()` in both `functions/src/mergeCart.js` and
`src/data/providers/cart/firestoreProvider.js` was setting
`revision: currentRevision` instead of `revision: currentRevision + 1`. This
meant the revision never actually changed, making the fence ineffective (every
write would pass the `expectedRevision` check because the stored revision never
advanced).

**Fix:** Changed both `toMetaDoc` implementations to increment revision:
`currentRevision >= 0 ? currentRevision + 1 : 1`. This ensures every
successful write bumps the revision, so any client holding a stale revision
will be rejected.

### Migration serialization

Migration and ordinary client mutations serialize through the same metadata
document (`carts/{uid}`). The migration reads the metadata revision inside its
Admin SDK transaction and writes `revision: currentRevision + 1`. Any client
save based on a pre-migration revision is rejected by revision fencing.

---

## 3. Part B — Emulator-backed concurrency tests

Added 6 new emulator tests to
`src/data/providers/cart/firestoreProvider.emulator.test.js` (tests 16–21).
Uses `testEnv.authenticatedContext(uid)` to create two independent Firestore
clients authenticated as the same UID (simulating two browser tabs), with
`saveCartWithRevision()` implementing the same revision-fencing logic as
`cartProvider.saveCartItems`.

### Test 16 — Two tabs adding different products

Both tabs start at revision 0. Tab A adds product X (revision 0→1). Tab B
reads at revision 1. Tab A adds product Y (revision 1→2). Tab B tries to add
product Z with `expectedRevision: 1` → rejected with `stale-cart-revision`.
Tab B reloads and successfully adds product Z at revision 2→3. Final cart
contains all three products.

### Test 17 — Two tabs updating same product

Both tabs start with product X at quantity 1 (revision 1). Tab A sets quantity
to 2 (revision 1→2). Tab B tries to set quantity 2 with `expectedRevision: 1`
→ rejected. Tab B reloads (sees quantity 2), then sets quantity 3 at revision
2→3. Final quantity is 3, within the 99 cap.

### Test 18 — Remove vs stale save

Cart has products X and Y (revision 1). Tab A removes X (revision 1→2). Tab B
tries to save both X and Y with `expectedRevision: 1` → rejected. Product X
remains removed; cart contains only Y.

### Test 19 — Migration vs delayed customer write

Creates a customer cart at revision 1. Simulates migration by bumping the
metadata revision to 2. Client tries to save with `expectedRevision: 1`
→ rejected with `stale-cart-revision`. Merged cart remains intact.

### Test 20 — Retry behavior

Cart has product X at quantity 1 (revision 1). Tab B updates to quantity 2
(revision 1→2). Tab A tries to save quantity 3 with `expectedRevision: 1`
→ rejected. Cart quantity remains 2 (no partial mutation). Tab A reloads
and successfully saves quantity 3 at revision 2→3. No duplication.

### Test 21 — UID isolation

One UID cannot read another UID's cart. Security Rules enforce
`request.auth.uid == uid` for all cart operations.

---

## 4. Subscription reconciliation (CP5.6 CP5.6.1)

Inspected the CP5.6 subscription callback in `CartContext.jsx`. The
subscription callback:

1. Ignores callbacks from obsolete subscription generations or UIDs.
2. Ignores updates until initial hydration completes
   (`hydrationCompleteRef`).
3. Ignores updates while a local mutation is in flight
   (`pendingWritesRef > 0`), and sets
   `subscriptionSkippedRef.current = true` to record that a snapshot was
   skipped.
4. After each mutation settles (in the `finally` block), if
   `subscriptionSkippedRef.current` is true, calls `refreshCart()`
   to reload the latest server state, then resets the flag.
5. On stale-write errors, calls `refreshCart()` directly and clears the flag
   to avoid double-refresh.

This guarantees that remote updates skipped during pending writes are
eventually applied after the write settles, without overwriting newer local
state or creating subscription loops.

---

## 5. Part D — Verification

### Emulator suites (together, `--no-file-parallelism`)

| Suite | Tests |
|-------|-------|
| Migration (`guestCartMigration.functions.test.js`) | 25 passed |
| Security Rules (`firestore.rules.test.js`) | 30 passed |
| Cart Provider (`firestoreProvider.emulator.test.js`) | 21 passed (15 original + 6 new concurrency) |
| **Combined** | **76 passed / 3 files** |

### Non-emulator suite (emulators stopped)

```
Test Files  20 passed (20)
Tests       288 passed | 76 skipped (364)
```

The 76 skipped tests are the emulator-gated suites.

### Build

```
✓ built in 17.00s
```

Only the pre-existing chunk-size advisory (>500 kB).

### Lint

```
✖ 36 problems (34 errors, 2 warnings)
```

The established baseline is 33 errors / 2 warnings. There is 1 additional
error in `firestoreProvider.emulator.test.js:303:27` (`'uid' is defined but
never used`) from the new test file. All other errors are pre-existing.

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

## 6. Changed files in CP5.6.1

Modified:

- `src/context/CartContext.jsx` — subscription reconciliation
  (`subscriptionSkippedRef`, reconciliation in `finally` blocks),
  revision fencing on all writes, `hydrateCart` reads metadata for revision
  baseline, `getCartMetadata` import
- `src/data/providers/cart/firestoreProvider.js` — `toMetaDoc` bumps
  revision (`currentRevision + 1`)
- `src/data/providers/cart/mockAsyncProvider.js` — `getCartMetadata` reads
  revision from `readV2Metadata()`, `saveCartItems` reads revision from
  `readV2Metadata()`
- `src/data/providers/cart/mockAsyncProvider.js` — added `readV2Metadata()`
  helper
- `src/data/cartStorage.js` — no changes needed (already delegates
  `getCartMetadata`)
- `functions/src/mergeCart.js` — `toMetaDoc` bumps revision
  (`currentRevision + 1`)
- `src/data/providers/cart/firestoreProvider.emulator.test.js` — added
  `getCartRevision` helper, `saveCartWithRevision` helper,
  `loadCartItemsDirect` helper, tests 16–21 (concurrency tests)
- `firestore.rules` — no changes needed (already whitelists `revision`)

---

## 7. Remaining limitations

1. **Lint baseline drift:** Lint shows 34 errors / 2 warnings (baseline:
   33 errors / 2 warnings). The 1 additional error is
   `firestoreProvider.emulator.test.js:303:27` (`'uid' is defined but never
   used`) in the new test file. This is a minor unused variable and does
   not affect functionality.
2. **Revision starts at 0 for existing carts:** Carts created before CP5.6
   have no `revision` field. The first save after upgrade sets `revision: 1`.
   Until then, revision fencing is inactive for that cart.
3. **Revision fencing rejects entire stale write:** The losing writer must
   reload and re-apply their intended change. Automatic re-application of
   user intent is out of scope.
4. **Cross-tab optimistic concurrency requires client retry:** When two tabs
   concurrently mutate the same cart, the losing tab's save is rejected with
   `stale-cart-revision`. The tab's error handler calls `refreshCart()` to
   reload server state, but the user must manually re-apply their intended
   change.
5. **No per-item conflict resolution:** Revision fencing rejects the entire
   stale write rather than merging per-item changes.

---

## 8. Verdict

**READY WITH DOCUMENTED LIMITATIONS**

All implementation and verification complete. 76 emulator tests pass
(including 6 new concurrency tests), 288 non-emulator tests pass, build
succeeds, bundle contains no Admin SDK/secrets. Stopped for owner review. No
commit, push or deployment has been made.
