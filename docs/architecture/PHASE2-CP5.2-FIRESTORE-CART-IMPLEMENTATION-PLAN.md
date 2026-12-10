# Deals on Wheels — Phase 2 CP5.2 Firestore Cart Implementation Plan

**Checkpoint:** Phase 2, CP5.2  
**Mode:** Read-only planning and technical readiness audit  
**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch:** `phase1/foundation`  
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`  
**Date:** 2026-11-11  
**Change class:** Documentation only. No application source, dependency, Firestore, Security Rules, Cloud Function, or persisted browser data was changed.

---

## 1. Verified Git baseline

| Check | Result |
|---|---|
| Branch | `phase1/foundation` |
| HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Upstream | `origin/phase1/foundation` |
| Remote branch HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (matches local) |
| Working tree | Pre-existing CP4/CP4.1/CP5.0/CP5.1/CP5.1.2 changes present; no CP5.2 changes |

Working tree before this report was created:

```text
 M docs/architecture/PHASE2-CP4-FIREBASE-PROJECT-SETUP.md
 M src/App.test.jsx
 M src/components/AuthModal.css
 M src/components/AuthModal.jsx
 M src/components/CartDrawer.jsx
 M src/components/CategoryGrid.jsx
 M src/context/AuthContext.test.jsx
 M src/context/CartContext.jsx
 M src/context/CartContext.test.jsx
 M src/data/cars.jsx
 M src/data/cartStorage.js
 M src/data/cartStorage.test.js
 M src/data/catalogRepository.js
 M src/data/catalogRepository.test.js
 M src/data/providers/cart/localStorageProvider.js
 M src/data/providers/catalog/staticProvider.js
 M src/data/providers/vehicle/staticProvider.js
 M src/data/vehicleRepository.js
 M src/data/vehicleRepository.test.js
 M src/pages/BuySellPage.jsx
 M src/pages/BuySellProductPage.jsx
 M src/pages/CartPage.jsx
 M src/pages/ProductPage.jsx
 M src/pages/TradePage.jsx
?? docs/architecture/PHASE2-CP4-FIREBASE-READINESS-REPORT.md
?? docs/architecture/PHASE2-CP4-RUNTIME-VERIFICATION-REPORT.md
?? docs/architecture/PHASE2-CP4.1-AUTH-UX-REPORT.md
?? docs/architecture/PHASE2-CP5-FIRESTORE-CART-READINESS-REPORT.md
?? docs/architecture/PHASE2-CP5.1-IMPLEMENTATION-REPORT.md
?? docs/architecture/PHASE2-CP5.1-PRODUCT-AND-MONEY-IMPLEMENTATION-PLAN.md
?? docs/architecture/PHASE2-CP5.1.1-OWNER-DECISION-COMPLIANCE-REPORT.md
?? docs/architecture/PHASE2-CP5.1.2-COMPLIANCE-CORRECTION-REPORT.md
?? src/components/AuthModal.test.jsx
?? src/data/cartLimits.js
?? src/data/cartMerge.js
?? src/data/cartMerge.test.js
?? src/data/catalog/
?? src/data/money.js
?? src/data/money.test.js
```

No CP5.2 source, test, or configuration change was made. No commit, push, merge, or deployment occurred. Firebase dependency `^13.2.0` is already present in `package.json`.

---

## 2. Existing cart architecture audit

### 2.1 Current architecture (synchronous localStorage)

The cart layer is entirely synchronous and localStorage-based:

| Component | File | Responsibility | Sync/Async |
|---|---|---|---|
| Cart provider | `src/data/providers/cart/localStorageProvider.js` | `loadCartItems()` / `saveCartItems()` against `cart:v2` | **Synchronous** |
| Cart storage adapter | `src/data/cartStorage.js` | Dual-key read (v2 authoritative, legacy v1 read-only), guest handoff (`cart:handoff`) | **Synchronous** |
| Cart context | `src/context/CartContext.jsx` | React state, `commitCart`, `addToCart`, `removeFromCart`, `updateQuantity`, `clearCart`, `cartTotals`, guest recovery | **Synchronous** (except `ensureAnonymousSession` / Firebase sign-in) |
| Auth provider | `src/data/providers/auth/firebaseAuthProvider.js` | Firebase Auth (anonymous + email/password) | Mixed (sign-in async, getCurrentUser sync) |
| Auth context | `src/context/AuthContext.jsx` | Firebase auth state listener, login/signup/link/logout, `preserveGuestCartBeforeIdentityChange` | Mixed |

### 2.2 Every synchronous assumption in the cart layer

| # | Assumption | Location | Impact of async migration |
|---|---|---|---|
| A1 | `loadCartItems()` returns items synchronously on first render | `CartContext.jsx:68` `useState(loadCartItems)` | Must become async hydration with loading/empty states |
| A2 | `commitCart()` persists and updates React state synchronously | `CartContext.jsx:89-95` | Must become async write with pending/error states |
| A3 | `addToCart` persists cart and handoff synchronously before `ensureAnonymousSession()` | `CartContext.jsx:343-345` | Must sequence async write before sign-in; handle write failure |
| A4 | `saveCartItems` returns `boolean` immediately | `localStorageProvider.js:77-98` | Firestore write returns a Promise; must await or fire-and-forget with error handling |
| A5 | `prepareGuestCart` writes `cart:v2` and handoff synchronously before auth | `CartContext.jsx:218-221` | Must become async; handoff binding order matters |
| A6 | `cartItemsRef` is the synchronous source of truth, read immediately after write | `CartContext.jsx:73, 276, 357` | Ref reads remain valid, but must reflect pending server state |
| A7 | `cartTotals` computed synchronously from `cartItems` | `CartContext.jsx:228-269` | Unchanged — totals remain derived from local state |
| A8 | `resolveIdentity()` reads `authProvider.getCurrentUser()` synchronously | `CartContext.jsx:49-64` | `getCurrentUser()` is sync once Firebase initialized; OK |
| A9 | `preserveGuestCartBeforeIdentityChange()` runs synchronously before login/signup | `AuthContext.jsx:25-65` | Must become async; snapshot before identity change |
| A10 | Cart matches by strict `item.id` equality; no dedup on read | `cartStorage.js:72-79, 184-186` | Unchanged for v2; applies to Firestore line documents |
| A11 | Legacy `cart` key is read-only, never written | `cartStorage.js:158-190` | Unchanged — CP5.2 must not delete or overwrite `cart` |

### 2.3 Components consuming cart state

| File | Cart context usage |
|---|---|
| `src/pages/CartPage.jsx` | `cartItems`, `updateQuantity`, `removeFromCart`, `cartTotals` |
| `src/components/CartDrawer.jsx` | `cartItems`, `removeFromCart`, `updateQuantity`, `cartTotals` |
| `src/pages/ProductPage.jsx` | `addToCart`, `setIsCartOpen` |
| `src/components/CategoryGrid.jsx` | `addToCart` (via `onAddToCart` prop) |
| `src/components/Navbar.jsx` | (indirectly via cart badge, if present) |

All consumers call context methods synchronously and render from `cartItems`/`cartTotals` synchronously. CP5.2 must preserve this component contract while the backing store becomes async.

### 2.4 Cart-consuming tests

| File | Coverage |
|---|---|
| `src/context/CartContext.test.jsx` | Add/remove/update/clear, quantity limit, overflow, persistence round-trip, legacy adaptation, CP3 handoff |
| `src/data/cartStorage.test.js` | v2 round-trip, legacy read-only, `$`/numeric/malformed preservation, handoff binding/recovery/clear guard |
| `src/data/cartMerge.test.js` | Pure merge logic, overflow, conflicts |
| `src/components/AuthModal.test.jsx` | Cart preservation during auth operations |
| `src/context/AuthContext.test.jsx` | Guest handoff before identity change |

These tests currently run synchronously against localStorage mocks. CP5.2 must not break them unless the contract intentionally changes.

---

## 3. Proposed Firestore schema

### 3.1 Design principles

- UID-scoped: one cart document per Firebase UID (`carts/{uid}`).
- Product IDs are safe Firestore document IDs: lowercase letters, digits, hyphens only (enforced by CP5.1 ID format `parts-<child>-<slug>`).
- No catalog data duplication: cart lines store a snapshot of name/image/price at add time, but reference `productId` for lookups.
- Money stored as integer paisa with explicit `currency: 'PKR'` (D1, D4).
- Quantity capped at 99 client-side; overflow preserved as `overflowQuantity` (D14).
- Legacy/unresolved entries preserved as `priceStatus` lines, excluded from PKR subtotal.
- Schema versioning for forward compatibility.
- Server timestamps (`FieldValue.serverTimestamp()`) for `updatedAt`; client timestamps only for `addedAt` snapshots.
- No client writes before Security Rules are deployed and verified (CP5.3 gate).

### 3.2 Cart document

**Path:** `carts/{uid}` where `{uid}` is the Firebase Auth UID (anonymous or customer).

```json
{
  "schema": "dealsonwheels.cart",
  "version": 2,
  "currency": "PKR",
  "uid": "anon-abc123",                          // Firebase Auth UID
  "identityType": "anonymous",                   // 'anonymous' | 'customer'
  "itemCount": 2,                                // number of distinct lines
  "unitCount": 5,                                // sum of allowed quantities
  "totalOverflowQuantity": 1,                    // sum of overflow quantities
  "unresolvedLineCount": 1,                      // lines with priceStatus != 'resolved'
  "resolvedLineCount": 1,                        // lines with priceStatus == 'resolved'
  "updatedAt": "<server timestamp>",
  "syncedAt": "<client timestamp>",              // last successful client write
  "pendingWrites": 0,                            // client-side counter for optimistic UI
  "lastError": null                              // last write error message (cleared on success)
}
```

**Security:** Document ID is the UID itself. Rules must ensure `request.auth.uid == resource.data.uid` for reads/writes. A user can never read or write another user's cart document.

### 3.3 Cart line subcollection

**Path:** `carts/{uid}/items/{productId}` where `{productId}` is the canonical parts product ID (e.g. `parts-wheels-forged-alloy-wheels-18`) or a legacy-safe key for unresolved entries.

For legacy/unresolved entries (no canonical product ID), use a synthetic document ID prefixed with `__legacy__` to avoid collisions with canonical product IDs:

```json
{
  "productId": "parts-wheels-forged-alloy-wheels-18",   // null for legacy/unresolved
  "source": "catalog",                                   // 'catalog' | 'legacy'
  "name": "Forged Alloy Wheels 18\"",
  "description": "...",
  "image": "/images/wheels/...",
  "quantity": 99,                                        // allowed quantity (capped at 99)
  "overflowQuantity": 1,                                 // preserved overflow
  "unitPrice": { "currency": "PKR", "amountMinor": 29999 }, // null if unresolved
  "legacyPrice": "$1,200.50",                            // original legacy string if unresolved
  "priceStatus": "resolved",                             // resolved | unsupported-currency | ambiguous-currency | invalid | missing
  "priceStatusDetail": "...",
  "addedAt": <client timestamp ms>,
  "updatedAt": "<server timestamp>"
}
```

**Security:** Subcollection document ID is the product ID. Rules must ensure `request.auth.uid == ../uid` (parent cart's UID). Legacy lines use `__legacy__<origin>__<random>` IDs which are also safe.

### 3.3.1 Why subcollection instead of embedded array

| Concern | Embedded array in one doc | Subcollection (proposed) |
|---|---|---|
| Document size limit (1 MiB) | Risk with many lines | No per-doc size issue |
| Concurrent line updates | Whole-doc rewrite conflicts | Per-line atomic updates |
| Per-line Security Rules | Not possible | Per-document rules on `carts/{uid}/items/{productId}` |
| Listener granularity | Entire cart re-emits | Can listen to specific lines or whole subcollection |

Subcollection is the safer choice for a cart that will grow and receive concurrent updates.

### 3.4 Stale price verification

Cart line `unitPrice` is a **snapshot** at add time. The catalog price may change later. Stale prices must not be silently trusted at checkout:

- CP5.2 client stores `unitPrice` snapshot and `addedAt`.
- CP5.2 does **not** revalidate prices on every read (that would require catalog reads per line).
- Future checkout (CP5.4+) must revalidate each line's `unitPrice` against the current catalog price on the server before creating an order, using a trusted Cloud Function (CP5-M1).
- If revalidation fails (price changed, product removed), the client must show a conflict and require user confirmation.

---

## 4. Async provider contract

### 4.1 Rationale for promises + listeners

Cart operations need both:

1. **Promises** for explicit user-initiated writes (add, update, remove, clear) so the UI can show pending/error states and wait for confirmation.
2. **Firestore listeners (`onSnapshot`)** for cross-tab sync and auth-driven cart switching, so a cart opened in one tab reflects changes made in another.

The repository contract (`cartRepository.js`) remains the single page-facing boundary. A new async provider is selected in `compose.js`.

### 4.2 Provider contract (proposed)

```js
// New file: src/data/providers/cart/firestoreProvider.js (planned, not yet implemented)

export const CART_STORAGE_KEY = 'carts';      // Firestore collection root
export const V2_CART_STORAGE_KEY = null;      // N/A for Firestore

// Async: returns Promise<{ items: Array<object>, hydrated: boolean }>
export const loadCartItems = (uid) => { ... };

// Async: returns Promise<boolean>
export const saveCartItems = (uid, items) => { ... };

// Async per-line operations
export const addOrUpdateCartLine = (uid, productId, line) => { ... };
export const removeCartLine = (uid, productId) => { ... };
export const clearCartLines = (uid) => { ... };

// Listener: returns unsubscribe function
export const subscribeToCart = (uid, callback) => { ... };
```

**Note:** This provider is planned for CP5.2B and is **not** implemented in this report. The localStorage provider remains active until Security Rules are verified (CP5.3).

### 4.3 Context adapter for async

`CartContext.jsx` must be adapted so:

- `cartItems` starts as `[]` with a `cartHydrated: boolean` flag (initially `false`).
- On mount, if a Firebase UID exists, call `loadCartItems(uid)` and set items when the promise resolves.
- `commitCart` becomes async: write to Firestore, then update local state only after success (or optimistically with rollback on failure).
- `addToCart` writes to Firestore, then calls `ensureAnonymousSession()` only after the write succeeds.
- `persistGuestCart` / `preserveGuestCartBeforeIdentityChange` become async and run before identity-changing auth calls.
- `cartTotals` remains synchronous, derived from local `cartItems`.

The page-facing context API (`addToCart`, `removeFromCart`, `updateQuantity`, `clearCart`, `cartTotals`, `cartCount`) must remain unchanged so components (`CartPage`, `CartDrawer`, `ProductPage`, `CategoryGrid`) do not need rewriting.

### 4.4 Hydration ordering

```
1. App mounts. Firebase Auth initializes (AuthContext useEffect).
2. CartProvider mounts. cartItems = [], cartHydrated = false.
3. Auth state changes -> resolveIdentity() -> uid known.
4. If uid exists: loadCartItems(uid) -> set cartItems, cartHydrated = true.
5. While cartHydrated === false: cart UI shows empty skeleton (no false empty state).
6. On logout: clear local cartItems, set cartHydrated = false, do NOT delete Firestore doc.
```

This prevents a "previous user's cart flashing under a different UID" (section 6.4).

---

## 5. Security dependency analysis

### 5.1 Required Firestore Security Rules (CP5.3)

The following rules are **required** before any real-user Firestore cart writes:

```
service cloud.firestore {
  match /databases/{database}/documents {
    // Cart document: only the owning UID can read/write
    match /carts/{uid} {
      allow read, write: if request.auth != null
        && request.auth.uid == uid
        && resource.data.uid == request.auth.uid;
      
      allow create: if request.auth != null
        && request.auth.uid == uid
        && request.resource.data.uid == request.auth.uid;
      
      // Subcollection items
      match /items/{productId} {
        allow read, write: if request.auth != null
          && request.auth.uid == /databases/$(database)/documents/carts/$(uid).uid;
        
        allow create: if request.auth != null
          && request.auth.uid == /databases/$(database)/documents/carts/$(uid).uid
          && request.resource.data.productId == productId;
      }
    }
  }
}
```

Additional validation rules should enforce:
- `currency == 'PKR'`
- `amountMinor` is a non-negative integer
- `quantity` is an integer in `[1, 99]`
- `overflowQuantity` is a non-negative integer
- `priceStatus` is one of the allowed values
- Document ID matches `productId` field for item writes

### 5.2 Safe sequence recommendation

| Phase | Work | Requires Security Rules? | Can deploy to users? |
|---|---|---|---|
| CP5.2A | Async provider scaffold + mocked tests (no Firebase writes) | No | Yes (behind flag, localStorage still active) |
| CP5.2B | Firestore provider implementation (writes to real Firestore) | **Yes — but only after CP5.3 rules deployed** | No (rules gate) |
| CP5.3 | Security Rules + Firestore emulator tests | N/A | Yes (rules only) |
| CP5.4 | Trusted guest-to-customer migration (Cloud Function) | Yes | Yes (after CP5.3) |

**Recommendation:** Implement CP5.2A (mocked provider, contract tests) now. Defer CP5.2B (real Firestore writes) until CP5.3 Security Rules are deployed and verified via emulator. This ensures no client can write to Firestore carts without rules protection.

**Critical:** The localStorage provider must remain the active provider in `compose.js` until both CP5.2B implementation AND CP5.3 rules are verified. The provider switch must be behind a feature flag.

---

## 6. Migration compatibility

### 6.1 Keys preserved (never deleted or overwritten)

| Key | Meaning | CP5.2 handling |
|---|---|---|
| `cart` | Legacy v1 cart (read-only) | Never touched by CP5.2 |
| `cart:v2` | Canonical v2 cart (localStorage) | Remains authoritative until provider switch |
| `cart:handoff` | CP3 guest handoff | Never touched; CP5.2 reads it for migration source only |

### 6.2 Provider switch safety

The provider switch in `compose.js` must satisfy:

1. **No silent overwrite:** When switching from localStorage to Firestore, the Firestore cart document must be initialized from `cart:v2` (if present and valid), not the other way around. `cart:v2` is never deleted.
2. **No data loss on switch-back:** If the provider is switched back to localStorage (rollback), `cart:v2` still contains the last locally-written state.
3. **First-write seeding:** On the first Firestore write for a UID that has a `cart:v2` but no Firestore doc, seed the Firestore doc from `cart:v2` and mark it as migrated.
4. **UID binding:** Firestore writes only occur for a known Firebase UID (anonymous or customer). Before auth, cart remains in `cart:v2` localStorage.

### 6.3 Guest handoff (`cart:handoff`) interaction

- CP5.2 does **not** implement guest-to-customer migration (CP5.4).
- CP5.2 reads `cart:handoff` as a migration source: if a user signs in and has a bound handoff, the handoff items may be offered as a merge preview (CP5.4 flow), but CP5.2 only loads them into local state — it does not auto-merge.
- CP3 handoff protections (UID binding, foreign UID isolation, verified-migration-only clearing) remain fully intact.

### 6.4 Anonymous vs customer UID

- Guest cart: UID = anonymous Firebase UID. Document `carts/{anonUid}`.
- Customer cart: UID = customer Firebase UID. Document `carts/{custUid}`.
- These are **separate documents**. CP5.2 does not auto-merge them. Merge is CP5.4.
- On anonymous sign-in, load `carts/{anonUid}`. On customer login, load `carts/{custUid}`. The guest cart remains in `carts/{anonUid}` untouched.

---

## 6. Error and offline behavior

### 6.1 Network unavailable during hydration

| Scenario | Behavior |
|---|---|
| `loadCartItems(uid)` fails (network down) | `cartItems = []`, `cartHydrated = true` (with `hydrationError` flag), UI shows "Unable to load cart — using local cart" and allows local adds. Local adds are queued. |
| User adds item while offline | Optimistically update local `cartItems`, increment `pendingWrites`, show "pending" indicator. On reconnect, flush pending writes to Firestore. |

### 6.2 Firestore permission denied

| Scenario | Behavior |
|---|---|
| `loadCartItems` rejected with permission denied | `cartItems = []`, `cartHydrated = true`, `hydrationError = 'permission-denied'`. UI shows "Cart unavailable". No partial data exposed. |
| Write rejected with permission denied | Rollback optimistic update, show error, keep `cartItems` in pre-write state. |

### 6.3 Authentication changing while cart loads

| Scenario | Behavior |
|---|---|
| UID A starts loading, then UID B signs in | Cancel/ignore UID A's pending promise. Only load UID B's cart. A "cartLoadId" (incrementing counter) is compared before applying results. |
| User logs out mid-write | Abort in-flight write if possible; clear local `cartItems`; do not write to UID B's document. |

### 6.4 Stale async responses from a previous UID

Every async cart operation carries a `cartLoadId` (or `writeId`) captured at call time. Before applying a resolved promise result to React state, compare the captured ID with the current ID. If stale, discard the result. This prevents:

> A previous user's cart must never flash or become visible under a different UID.

### 6.5 Concurrent cart updates

- Client-side `pendingWrites` counter serializes optimistic updates: only one write in flight at a time; subsequent writes queue.
- Firestore document updates use `update()` with field paths (not `set()`) to avoid overwriting concurrent changes to unrelated fields.
- Line-level subcollection writes are atomic per document.

### 6.6 Browser reload during pending operations

- `pendingWrites` and optimistic state are in-memory only (not persisted). On reload, they reset to 0 / empty.
- On reload, `loadCartItems(uid)` reads the last server-committed state. Any unflushed optimistic writes are lost (acceptable — the user can re-add).
- The user is shown a toast if there were pending writes that did not complete before reload.

---

## 7. Implementation plan

### Phase CP5.2A — Async provider scaffold (no Firestore writes, rules-independent)

**Files:**
- `src/data/providers/cart/firestoreProvider.js` (new) — scaffold with exported contract; all functions return resolved/rejected promises using localStorage as the backing store (drop-in replacement for testing the async contract).
- `src/data/cartRepository.js` — no change (already delegates to `compose.js`).
- `src/data/compose.js` — add optional `cartProvider` selection behind a feature flag (default remains localStorage).
- `src/data/providers/cart/firestoreProvider.test.js` (new) — mock tests for the async contract.

**Deliverables:**
- Provider contract defined and tested against mocked Firestore.
- No behavior change to the running app (localStorage still active).
- Can be deployed to users safely.

**Gate:** Pass tests + lint baseline unchanged.

---

### Phase CP5.2B — Firestore provider implementation (requires CP5.3 rules)

**Files:**
- `src/data/providers/cart/firestoreProvider.js` — real implementation using `firebase/firestore` (already a dependency).
- `src/context/CartContext.jsx` — async adapter: `cartHydrated` flag, async `commitCart`, `loadCartItems` on mount, `cartLoadId` staleness checks.
- `src/context/AuthContext.jsx` — `preserveGuestCartBeforeIdentityChange` becomes async; await before login/signup.
- `src/firebase/firestore.js` (new) — Firestore instance initialization, exported `db`.

**Deliverables:**
- Real Firestore reads/writes for cart documents and line subcollections.
- Offline/optimistic write handling.
- Stale-response prevention.

**Gate:** CP5.3 Security Rules deployed and emulator tests passing BEFORE this phase is enabled in `compose.js`.

---

### Phase CP5.3 — Security Rules and emulator tests (separate checkpoint)

**Files:**
- `firestore.rules` (new, repo root or `src/firebase/`) — cart document and subcollection rules.
- `src/firebase/rules.test.js` (new) — emulator tests for rules.

**Gate:** All emulator tests pass before CP5.2B is enabled.

---

### Phase CP5.4 — Guest-to-customer migration (separate checkpoint, not in scope)

**Files:**
- Cloud Function for trusted migration (CP5-M1).
- Guest claim capability (CP5-M2).
- Merge UI with conflict summary (CP5-M5).

**Not implemented in CP5.2.**

---

## 8. Test strategy

### 8.1 Unit tests (CP5.2A, mock-based)

| Test file | Coverage |
|---|---|
| `firestoreProvider.test.js` | Load/save/remove/clear return promises; localStorage fallback behaves identically to current provider; contract shape matches `cartProvider`. |
| `CartContext.test.jsx` (updated) | Async hydration sets `cartHydrated`; stale-response prevention (cartLoadId); offline add queues and flushes; permission denied shows error without crashing; logout clears local cart without deleting Firestore doc. |
| `cartMerge.test.js` | Already exists; unchanged (pure function). |
| `cartStorage.test.js` | Already exists; unchanged (localStorage still supported). |

### 8.2 Emulator tests (CP5.3)

| Test | Coverage |
|---|---|
| `firestore.rules.test.js` | UID isolation (user A cannot read user B's cart); create requires matching UID; item write requires parent cart UID match; invalid `amountMinor`/`quantity` rejected; `currency` must be `PKR`. |

### 8.3 Regression gates

| Gate | Threshold |
|---|---|
| `npm test` | All existing tests pass (239 + new CP5.2 tests) |
| `npm run build` | Successful |
| `npm run lint` | 33 errors / 2 warnings (baseline unchanged) |
| Firestore emulator | All rules tests pass (CP5.3) |

---

## 9. Risks and rollback

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Async hydration shows empty cart flash | Medium | Medium | `cartHydrated` flag; skeleton UI until hydrated |
| Previous user's cart visible under new UID | Low | High | `cartLoadId` staleness checks; clear local state on logout before loading new UID |
| Firestore write fails after optimistic UI update | Medium | Medium | Rollback on error; `pendingWrites` counter; user-visible error toast |
| Provider switch overwrites `cart:v2` | Low | High | Never write to `cart:v2` from Firestore path; seed Firestore from `cart:v2`, not vice versa |
| Security rules too permissive | Low | High | CP5.3 rules deployed and emulator-verified before enabling CP5.2B |
| Dependency on Firebase SDK version | Low | Low | `firebase: ^13.2.0` already present; no new dependencies |

### Rollback approach

1. Set the feature flag in `compose.js` back to `localStorageProvider`.
2. The `firestoreProvider.js` file remains but is unused.
3. `cart:v2` in localStorage is untouched throughout — rollback is instantaneous.
4. No Firestore data is deleted during rollback (documents remain but are no longer written to).

---

## 10. Open questions / unresolved

1. **Feature flag name and default:** The provider switch flag needs a name (e.g. `VITE_CART_FIRESTORE_ENABLED`) and should default to `false` until CP5.3 rules are verified.
2. **Offline queue persistence:** Should pending writes survive a page reload? Currently planned as in-memory only (lost on reload). Confirm this is acceptable.
3. **Listener cleanup:** Ensure `onSnapshot` unsubscribes on `CartProvider` unmount and on UID change to avoid memory leaks and cross-UID listeners.
4. **Batch writes:** Should multi-line operations (e.g., merge from guest handoff) use Firestore `WriteBatch`? Recommended for atomicity, to be decided in CP5.2B.
5. **Cart document size:** With many lines and snapshots, the `carts/{uid}` document could grow. Subcollection design mitigates this, but metadata fields should stay lean.

---

## 11. Verdict

**READY**

The CP5.2 architecture is sound and the current synchronous cart layer is well-factored (repository/provider boundary already exists in `compose.js`). The recommended phased approach (CP5.2A mock → CP5.3 rules → CP5.2B real Firestore → CP5.4 migration) ensures no client writes to Firestore before Security Rules are verified, and no existing localStorage data is ever deleted or overwritten.

No source changes were made in this checkpoint. Stopping for owner review. Do not implement CP5.2 yet.
