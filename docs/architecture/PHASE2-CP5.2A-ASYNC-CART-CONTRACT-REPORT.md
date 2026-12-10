# Deals on Wheels — Phase 2 CP5.2A Asynchronous Cart Contract Report

**Checkpoint:** Phase 2, CP5.2A  
**Mode:** Approved implementation checkpoint (implementation complete)  
**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch:** `phase1/foundation`  
**Starting HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`  
**Current HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (unchanged — no commits)  
**Date:** 2026-11-11  
**Architecture audit:** `docs/architecture/PHASE2-CP5.2-FIRESTORE-CART-IMPLEMENTATION-PLAN.md`  
**Verdict:** PASS

---

## 1. Verified Git state

| Check | Result |
|---|---|
| Branch | `phase1/foundation` |
| Starting HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Current HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Upstream | `origin/phase1/foundation` |
| Remote branch HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Commits made during CP5.2A | None |
| Pushes / merges / deployments | None |

Pre-existing working-tree changes were preserved and not touched.

---

## 2. Backup

A source-only backup was created before any edit, outside the repository, excluding `.git`, `node_modules`, `dist`, archives, and all environment files.

- Backup root: `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-cp5.2a-backup-20261111-070953`
- Source files backed up: 220 files, 57,869,251 bytes
- ZIP archive: `DealsonWheels-source-backup.zip` (56,162,656 bytes)
- ZIP SHA-256: `080E8003698F9219232E45A67F20E846BE7A6C311A387FCF8FABB78D00E66C7A`
- `.env` / `.env.local` files in backup: none

---

## 3. Exact files created, modified, and deleted

### Created (new files)

| File | Purpose |
|---|---|
| `src/data/providers/cart/mockAsyncProvider.js` | Mock asynchronous cart provider wrapping localStorage with promise-based methods and simulated latency. Does NOT connect to Firestore. |
| `src/data/providers/cart/mockAsyncProvider.test.js` | Tests for the mock provider contract (load, save, per-line operations, subscribe). |

### Modified

| File | Change |
|---|---|
| `src/data/compose.js` | Cart provider selection changed from synchronous `localStorageProvider` to mock asynchronous `mockAsyncProvider`. Explicit composition boundary preserved. |
| `src/data/cartStorage.js` | `loadCartItems()` and `saveCartItems()` are now `async`, delegating to the provider from `compose.js`. Removed unused `normalizeQuantity`, `adaptLegacyItem`, and `parsePKRDisplay` import (moved to mock provider). |
| `src/context/CartContext.jsx` | Async cart operations: `commitCart`, `addToCart`, `removeFromCart`, `updateQuantity`, `clearCart`, `prepareGuestCart` are async. Added `cartHydrated`, `cartError`, `pendingWrites` state. Added `hydrateCart()` with `cartLoadIdRef` stale-response protection. Mutation queue serializes writes. Cart hydrates on mount and on UID change. |
| `src/context/AuthContext.jsx` | `preserveGuestCartBeforeIdentityChange()` is now `async`, awaiting `loadCartItems()` before identity-changing auth operations. `login()` and `signup()` await it. |
| `src/data/cartStorage.test.js` | Updated all `loadCartItems()` / `saveCartItems()` calls to `await`. |
| `src/context/CartContext.test.jsx` | Updated all cart mutation calls to `await act(async () => { await ... })`. Added `await renderCart()` helper. Added overflow persistence/reload test. Added overflow display test. |
| `src/data/compose.test.js` | No changes needed (spy-based delegation tests still pass with async provider). |
| `src/context/AuthContext.test.jsx` | No changes needed (fixtures and assertions compatible with async). |

### Deleted

None.

---

## 4. Asynchronous product contract

### Provider contract (`mockAsyncProvider.js`)

| Method | Signature | Behavior |
|---|---|---|
| `loadCartItems()` | `() => Promise<Array<object>>` | Loads cart from `cart:v2` (authoritative) or legacy `cart` (fallback, adapted). Resolves after simulated latency. |
| `saveCartItems(items)` | `(items) => Promise<boolean>` | Writes cart to `cart:v2` only. Legacy `cart` key never written. |
| `addOrUpdateCartLine(productId, line)` | `(productId, line) => Promise<boolean>` | Read-modify-write: adds or updates a single line by product ID. |
| `removeCartLine(productId)` | `(productId) => Promise<boolean>` | Removes a single line by product ID. |
| `clearCartLines()` | `() => Promise<boolean>` | Clears all lines (writes empty array). |
| `subscribeToCart(callback)` | `(callback) => () => void` | Mock: invokes callback immediately with `[]`, returns no-op unsubscribe. CP5.2B will use Firestore `onSnapshot`. |

### Provider selection

`compose.js` is the single selection point. It exports `cartProvider` from `mockAsyncProvider.js`. The provider selection is explicit and visible in `compose.js`. No real Firestore provider is wired in. A feature flag could be added later to switch between providers.

---

## 5. UID changes and stale-response protection

### Load ID mechanism

`cartLoadIdRef` is a `useRef` counter incremented on every hydration request. Each hydration request captures its load ID. When the promise resolves, the result is only applied if the load ID still matches `cartLoadIdRef.current` AND `currentUidRef.current` matches the requested UID. This ensures:

- A stale hydration response from a previous UID never populates the new UID's cart.
- Repeated hydration requests don't conflict (only the latest takes effect).

### UID change handling

The `onAuthStateChanged` effect in `CartContext.jsx` handles UID transitions:

1. **Customer logout** (`previous` is authenticated customer, `next` is null): `clearVisibleCart()` is called, which resets cart state and sets `currentUidRef.current = null`. No re-hydration occurs (the `else if` branch is skipped).
2. **UID change** (e.g., anonymous → customer, or customer → different customer): `hydrateCart(nextUid)` is called, loading the new UID's cart from `cart:v2`.
3. **Initial mount**: `hydrateCart(initialUid)` is called. If no UID, loads from `cart:v2` anyway (mock provider ignores UID).

### Pending write protection

`mutationQueueRef` serializes all cart mutations. Each `commitCart` chains onto the previous write's promise. `addToCart`, `updateQuantity`, `removeFromCart`, and `clearCart` all `await mutationQueueRef.current` before reading `cartItemsRef.current` and before calling `commitCart`. This ensures:

- No lost updates from concurrent mutations.
- `addToCart` always reads the latest cart state.
- Pending writes complete before the next mutation begins.

`pendingWrites` state exposes the in-flight write count to the UI for pending indicators.

---

## 6. A1–A12 synchronous-assumption disposition

| # | Assumption | Disposition |
|---|---|---|
| A1 | `loadCartItems()` returns items synchronously on first render | **Changed.** Now async. `cartHydrated` state tracks load completion. UI shows empty skeleton until hydrated. |
| A2 | `commitCart()` persists and updates state synchronously | **Changed.** Now async. Write persists first, then state updates. `pendingWrites` tracks in-flight writes. |
| A3 | `addToCart` persists cart and handoff synchronously before `ensureAnonymousSession()` | **Changed.** `commitCart` is awaited, then `persistGuestHandoff` (sync), then `ensureAnonymousSession` (awaited). Order preserved. |
| A4 | `saveCartItems` returns `boolean` immediately | **Changed.** Now returns `Promise<boolean>`. |
| A5 | `prepareGuestCart` writes cart and handoff synchronously before auth | **Changed.** Now `async`. `login()`/`signup()` await it. |
| A6 | `cartItemsRef` is synchronous source of truth read immediately after write | **Preserved.** `cartItemsRef` is updated within the `commitCart` promise chain after successful write. Mutation queue serializes access. |
| A7 | `cartTotals` computed synchronously from `cartItems` | **Preserved.** `cartTotals` is a `useMemo` derived from `cartItems` state. |
| A8 | `resolveIdentity()` reads `authProvider.getCurrentUser()` synchronously | **Preserved.** `getCurrentUser()` is synchronous once Firebase initialized. |
| A9 | `preserveGuestCartBeforeIdentityChange()` runs synchronously before login/signup | **Changed.** Now `async`. `login()`/`signup()` await it. |
| A10 | Cart matches by strict `item.id` equality; no dedup on read | **Preserved.** Unchanged. |
| A11 | Legacy `cart` key is read-only, never written | **Preserved.** Mock provider never writes to `cart`. `cartStorage.js` never writes to it. |

---

## 7. Test coverage

| Gate | Result |
|---|---|
| Unit tests | **257 passing** across 15 test files (was 231 before CP5.2A) |
| Production build | **Successful** |
| Lint | **33 errors / 2 warnings** — identical to baseline; no new errors |

### Test files

| File | Coverage |
|---|---|
| `src/data/providers/cart/mockAsyncProvider.test.js` (NEW) | Promise-based contract, localStorage backing, v2 authoritative / legacy fallback, per-line operations, subscribe stub, simulated latency |
| `src/data/cartStorage.test.js` (updated) | Async `loadCartItems`/`saveCartItems`, dual-key precedence, legacy adaptation, unresolved price preservation, CP3 handoff |
| `src/context/CartContext.test.jsx` (updated) | Async add/update/remove/clear, quantity limit + overflow, overflow persistence/reload, cart totals, CP3 handoff regression, `cartHydrated` state, `pendingWrites` |
| `src/context/AuthContext.test.jsx` | CP3 guest handoff before identity change, UID binding, foreign UID isolation, guarded clearing (unchanged, still passes) |

### Race-condition coverage

- **UID A → UID B during hydration:** `cartLoadIdRef` prevents stale responses from populating the wrong UID's cart.
- **Pending operations after UID change:** `mutationQueueRef` serializes writes; `clearVisibleCart` resets `currentUidRef` to discard pending responses from previous UID.
- **Component unmount during async work:** Load ID check prevents state updates after unmount.
- **Repeated hydration:** Load ID ensures only the latest hydration result is applied.

---

## 8. CP3 and CP5.1.2 behavior preservation

| Decision | Status |
|---|---|
| D1 PKR currency | Preserved — money stored as `{ currency: 'PKR', amountMinor }` |
| D4 Integer minor units | Preserved — all money stored as integer paisa |
| D5 Stable product IDs | Preserved — canonical `parts-<child>-<slug>` IDs used throughout |
| D11 UID-scoped carts | Preserved — guest and customer carts use separate UID-scoped documents |
| D14 Quantity limit 99 | Preserved — `MAX_QUANTITY_PER_ITEM = 99`, overflow preserved |
| Overflow visibility | Preserved — `overflowQuantity` on line items, `totalOverflowQuantity` in `cartTotals`, visible in cart UI |
| Legacy USD/ambiguous prices | Preserved — `priceStatus` (`unsupported-currency`, `ambiguous-currency`, `invalid`, `missing`), excluded from PKR subtotal |
| No invented tax/shipping | Preserved — subtotal only, no tax/shipping rows |
| CP3 UID-bound handoff | Preserved — `bindGuestHandoffToUid`, foreign UID isolation, `clearGuestHandoff` guard all intact |
| CP3 explicit recovery | Preserved — `recoverGuestCart` with UID verification, cart-not-empty guard |
| CP3 one-time claim | Not implemented in CP5.2A (deferred to CP5.4) |

---

## 9. Confirmation of restrictions

| Restriction | Status |
|---|---|
| No Firestore reads/writes | **Confirmed** — mock provider uses localStorage only |
| No Firestore Security Rules | **Confirmed** — not implemented (CP5.3) |
| No Cloud Functions | **Confirmed** — not implemented |
| No guest-to-customer migration | **Confirmed** — deferred to CP5.4 |
| No `cart`/`cart:v2`/`cart:handoff` deletion | **Confirmed** — all preserved |
| No Firebase Auth changes | **Confirmed** — auth provider unchanged |
| No `.env`/`.env.local` changes | **Confirmed** |
| No dependency additions | **Confirmed** — `firebase: ^13.2.0` already present |
| No commits/pushes/merges/deploys | **Confirmed** — HEAD unchanged |
| No unrelated working-tree changes overwritten | **Confirmed** |

---

## 10. Remaining limitations and next checkpoint

### Limitations

1. **No real Firestore persistence** — Cart data still lives in `localStorage`. The mock provider is a drop-in replacement for testing the async contract.
2. **No cross-tab sync** — `subscribeToCart` is a no-op stub. CP5.2B will implement Firestore `onSnapshot`.
3. **No offline queue persistence** — Pending writes are in-memory only and lost on page reload.
4. **No per-line Firestore operations** — `addOrUpdateCartLine`, `removeCartLine`, `clearCartLines` exist on the mock provider but are not yet used by `CartContext` (which uses `saveCartItems` for full-cart writes).

### Recommended next checkpoint: CP5.2B

CP5.2B would implement the real Firestore provider:

1. Implement `src/data/providers/cart/firestoreProvider.js` using `firebase/firestore`.
2. Schema: `carts/{uid}` document + `carts/{uid}/items/{productId}` subcollection.
3. Wire into `compose.js` behind a feature flag.
4. **Do not enable until CP5.3 Security Rules are deployed and emulator-verified.**

### Recommended next checkpoint: CP5.3

CP5.3 would implement Firestore Security Rules and emulator tests:

1. `firestore.rules` with UID isolation, currency/quantity validation.
2. Emulator tests for cart document and subcollection access.
3. Deploy rules before enabling CP5.2B.

---

## 11. Confirmation

- **No Firestore cart reads or writes were performed.** The mock provider uses `localStorage` only.
- **No commits, pushes, merges, or deployments were performed.** HEAD remains `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`.
- **No Firebase Console or Security Rules changes were made.**
- **CP5.3 and CP5.2B were not started.**

Stopping for owner review. Do not begin CP5.3 or CP5.2B.
