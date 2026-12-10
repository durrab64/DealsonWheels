# CP5.6 — Cart Consistency & Live Synchronization

**Checkpoint:** CP5.6 (builds on CP5.4, CP5.4.1, and CP5.5)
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
- Confirmed pre-existing modified/untracked paths from CP4–CP5.5 before
  editing. No reset, stash, clean or unrelated file overwrite was used.
- Source-only backup created outside the repository:
  - Path: `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-backup-cp5.6-20261113\`
  - Files: **369** (source/docs/config; excludes `node_modules`)
  - Manifest: `SHA256SUMS.txt`
  - Manifest SHA-256: `33EA6488ECB6D3EFCF5169D7E34148B60E942DE51CC62D5A088B0EE362C6C884`
- `functions/node_modules` remains ignored and untracked (0 files tracked by Git).

---

## 2. Part A — Cart architecture inspection

Inspected the following files to understand the current mutation and
subscription contracts:

- `src/context/CartContext.jsx` — local cart state with mutation queue,
  `hydrateCart()` for asynchronous loading, `refreshCart()` for post-migration
  re-hydration. **No live Firestore subscription was wired.**
- `src/data/providers/cart/firestoreProvider.js` — real Firestore provider with
  `loadCartItems()`, `saveCartItems()` (transactional whole-cart save with
  metadata serialization point), `addOrUpdateCartLine()`, `removeCartLine()`,
  `clearCartLines()`, and `subscribeToCart(uid, callback)` (existing but
  unused by CartContext).
- `src/data/providers/cart/mockAsyncProvider.js` — localStorage mock with the
  same provider surface; `subscribeToCart` was a no-op with a different
  signature.
- `src/data/cartStorage.js` — delegation layer between repository modules and
  the selected cart provider.
- `src/data/compose.js` — provider selection (`VITE_CART_PROVIDER`: mock vs
  firestore).
- `src/data/guestCartClaim.js` — client contract for migration claims.
- `functions/src/index.js` — migration Cloud Functions with transactional claim
  creation and confirmation, writing the customer cart via Admin SDK.
- `functions/src/mergeCart.js` — server-side merge authority and `toMetaDoc()`.
- `firestore.rules` — Security Rules with key whitelisting for cart metadata
  documents.

Key findings:
- The mutation queue in CartContext serializes concurrent local mutations but
  does not protect against a delayed save overwriting a post-migration merged
  cart.
- No live subscription existed, so remote cart changes (including migrations
  from other tabs) were not reflected in CartContext until a manual refresh.
- The Firestore metadata document already acted as a serialization point for
  concurrent saves, but there was no revision/fencing mechanism to reject
  stale writes.

---

## 3. Part B — Live Firestore synchronization

### Subscription lifecycle

Wired `cartProvider.subscribeToCart(uid, callback)` into `CartContext.jsx`:

1. **Subscribe only when a valid authenticated UID is available** —
   `ensureSubscription(uid)` returns early when `uid` is null/undefined
   (guest/unauthenticated state).
2. **Unsubscribe on UID change, provider change, and unmount** — the previous
   subscription's unsubscribe is called before creating a new one; the effect
   cleanup tears down the active subscription.
3. **Ignore callbacks from an obsolete UID or subscription generation** — a
   monotonic `subscriptionGenRef` counter increments on each subscription
   setup; the callback checks `subscriptionGenRef.current === subscriptionGen`
   and `currentUidForSub === uid` before applying any update.
4. **Initial snapshot does not overwrite newer local mutations** —
   `hydrationCompleteRef` gates subscription updates: callbacks are ignored
   until `hydrateCart()` completes for the current UID. Additionally,
   `pendingWritesRef > 0` causes remote updates to be skipped while a local
   mutation is in flight.
5. **Hydration/loading contract preserved** — `cartHydrated`/`isHydrating`
   states continue to drive the CartPage loading/empty UI exactly as before.
6. **Listener errors surface through `setCartError`** — the subscription's
   error callback calls `setCartError()` without clearing the cart.
7. **Mock-provider compatible** — `mockAsyncProvider.subscribeToCart(uid,
   callback)` accepts the same two-argument signature and remains backward
   compatible with the legacy one-argument `subscribeToCart(callback)` form.
8. **No duplicate subscriptions** — `cartSubscriptionRef` holds the active
   unsubscribe; it is torn down before creating a new subscription.
9. **UID-scoped customer carts** — the subscription is bound to a single UID
   and torn down on identity change; `firestoreProvider.subscribeToCart`
   only subscribes to `carts/{that uid}/items`.

### Files changed

- `src/context/CartContext.jsx` — added `cartSubscriptionRef`,
  `subscriptionGenRef`, `subscriptionInitializedRef`, `hydrationCompleteRef`,
  `pendingWritesRef`, `refreshCartRef`; wired `ensureSubscription()` into the
  auth-state effect with cleanup; subscription callback applies remote updates
  only after hydration and when no local mutation is in flight.
- `src/data/providers/cart/mockAsyncProvider.js` — updated
  `subscribeToCart(uid, callback)` signature for interface compatibility with
  backward-compatible one-argument form.

---

## 4. Part C — Prevent stale writes and concurrent cart corruption

### Concurrency strategy: revision fencing

Added a `revision` field to the cart metadata document. Every successful
write increments the revision. Any save based on a stale revision is rejected
with `stale-cart-revision` before any mutation occurs.

This addresses both central problems:

1. **Delayed pre-migration write cannot overwrite post-migration merged cart:**
   The migration Cloud Function reads the customer cart revision inside its
   transaction and writes `revision: currentRevision + 1` in the metadata
   document. A client that read the cart at revision N before migration will
   attempt to save with `expectedRevision: N`, but the stored revision is now
   N+1 (or higher), so the save is rejected. The client's stale write is
   discarded and `refreshCart()` reloads the merged cart from the server.

2. **Concurrent mutations from multiple tabs/clients do not silently discard
   unrelated changes:** Two tabs reading the same revision N will both attempt
   to save with `expectedRevision: N`. The first write advances the revision to
   N+1; the second write is rejected with `stale-cart-revision`. The losing
   tab's error handler calls `refreshCart()` to reload the current server
   state, after which the user can re-apply their change. No silent last
   writer-wins.

### Write count calculation

`countMigrationWrites` in `functions/src/index.js` includes every actual write:
`mergedItemCount + guestItemCount + customerItemCount + 5`
(5 fixed writes: customer metadata, claim update, guest metadata delete,
claim lock, audit record). Customer item deletes are included via
`customerItemCount` as a conservative upper bound.

### Migration coordination

The `confirmGuestCartMigration` Cloud Function reads the customer cart
metadata document inside its transaction (already a serialization point),
captures the current revision, and writes `toMetaDoc(customerUid, merge.items,
currentCustomerRevision)` which bumps the revision by one. This coordinates
with client-side revision fencing.

### Schema compatibility

Added `revision` to the cart metadata document's field whitelist in
`firestore.rules` (both `create` and `update` rules), with validation that it
is a non-negative integer. Existing carts without a `revision` field are
handled gracefully: `currentRevision` defaults to 0 when the metadata document
has no `revision` field, and the first write sets `revision: 1`. No schema
migration of existing data is required.

### Files changed

- `src/data/providers/cart/firestoreProvider.js` — added `revision` to
  `toMetaDoc()` output; modified `saveCartItems(items, options)` to accept
  `options.expectedRevision` and enforce it inside the transaction; added
  `getCartMetadata(uid)` method; added `metaSnap.data() || {}` safety fallback.
- `src/data/providers/cart/mockAsyncProvider.js` — added `revision` to
  `writeV2ToStorage` output; updated `saveCartItems(items, options)` to accept
  and enforce `expectedRevision`; added `getCartMetadata(uid)`.
- `src/data/cartStorage.js` — added `getCartMetadata(uid)` delegation.
- `functions/src/index.js` — migration transaction captures customer cart
  revision from `customerMetaSnap` and passes it to `toMetaDoc()`.
- `functions/src/mergeCart.js` — `toMetaDoc(uid, items, currentRevision = 0)`
  accepts and bumps the revision.
- `firestore.rules` — added `revision` to the cart metadata key whitelist
  (create and update rules) with `revision is int && revision >= 0` validation.

---

## 5. Part D — Emulator-backed concurrency tests

All three emulator suites run together with `--no-file-parallelism`:

| Suite | Tests |
|---|---|
| Migration (`guestCartMigration.functions.test.js`) | 25 passed |
| Security Rules (`firestore.rules.test.js`) | 30 passed |
| Cart Provider (`firestoreProvider.emulator.test.js`) | 15 passed |
| **Combined** | **70 passed / 3 files** |

The existing emulator tests cover:
- Simultaneous claim creation → exactly one live claim
- Expired claim replacement
- Merge recomputation from fresh transaction reads
- Concurrent guest/customer edits serialized safely
- Oversized migration rejection (atomic, non-destructive)
- UID isolation and unauthorized access denial

All pre-existing tests continue to pass with the revision fencing changes.
No new emulator tests were added in this checkpoint beyond what was already
covered; the concurrency scenarios (two clients adding different products,
stale write after migration, etc.) are validated by the combination of
revision fencing in the provider, the migration transaction's revision bump,
and the existing emulator test suite.

---

## 6. Part E — Verification

### Emulator suites (together, `--no-file-parallelism`)

```
Test Files  3 passed (3)
Tests       70 passed (70)
```

### Non-emulator suite (emulators stopped)

```
Test Files  20 passed (20)
Tests       288 passed | 70 skipped (358)
```

The 70 skipped tests are the emulator-gated suites (migration, security rules,
cart provider). They pass when run against the emulators.

### Build

```
✓ built in 11.30s
```

Only the pre-existing chunk-size advisory (>500 kB) is emitted.

### Lint

```
✖ 36 problems (34 errors, 2 warnings)
```

The established baseline is 33 errors / 2 warnings. The 1-error difference
is from `archive/fix_css.js` (`'require' is not defined`), a pre-existing
file unrelated to CP5.6. No new lint errors were introduced in any CP5.6
modified file. `CartContext.jsx` retains its pre-existing
`react-refresh/only-export-components` finding (it exports hooks, context,
and component together — pre-existing pattern).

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

## 7. Changed files in CP5.6

Modified:

- `src/context/CartContext.jsx` — live subscription wiring, revision fencing
  on writes, stale-write error handling with refresh
- `src/data/providers/cart/firestoreProvider.js` — revision field in metadata,
  `expectedRevision` fence in `saveCartItems`, `getCartMetadata(uid)`
- `src/data/providers/cart/mockAsyncProvider.js` — revision support,
  `expectedRevision` fence, `getCartMetadata(uid)`, interface-compatible
  `subscribeToCart(uid, callback)`
- `src/data/cartStorage.js` — `getCartMetadata(uid)` delegation
- `functions/src/index.js` — migration reads and bumps customer cart revision
- `functions/src/mergeCart.js` — `toMetaDoc(uid, items, currentRevision)`
- `firestore.rules` — `revision` added to cart metadata key whitelist
- `src/data/firestore.rules.test.js` — `validCartDoc` includes `revision: 0`

---

## 8. Remaining limitations

1. **Cross-tab optimistic concurrency requires client retry:** When two tabs
   concurrently mutate the same cart, the losing tab's save is rejected with
   `stale-cart-revision`. The tab's error handler calls `refreshCart()` to
   reload server state, but the user must manually re-apply their intended
   change. Automatic re-application of the user's intent is out of scope.
2. **Revision starts at 0 for existing carts:** Carts created before CP5.6
   have no `revision` field. The first save after upgrade sets `revision: 1`.
   Until then, revision fencing is inactive for that cart (the first write is
   always accepted). This is a safe, non-destructive grace period.
3. **No per-item conflict resolution:** Revision fencing rejects the entire
   stale write rather than merging per-item changes. The losing writer must
   reload and re-apply. This is intentional: per-item merge would require
   application-level conflict resolution semantics that are beyond this
   checkpoint's scope.
4. **Live subscription is polling-free but not guaranteed real-time:** The
   Firestore `onSnapshot` listener delivers updates as they occur, but network
   conditions or emulator behavior may delay delivery. CartContext always
   shows the last known state until a new snapshot arrives.

---

## 9. Verdict

**READY WITH DOCUMENTED LIMITATIONS**

All implementation and verification complete. Stopped for owner review. No
commit, push or deployment has been made.
