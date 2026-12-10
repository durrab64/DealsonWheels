# Deals on Wheels — Phase 2 CP5.2A Independent Verification Audit

**Checkpoint:** Phase 2, CP5.2A  
**Mode:** Strictly read-only independent verification audit  
**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch:** `phase1/foundation`  
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`  
**Date:** 2026-11-11  
**Primary report under audit:** `docs/architecture/PHASE2-CP5.2A-ASYNC-CART-CONTRACT-REPORT.md`  
**Verdict:** PASS WITH LIMITATIONS

---

## 1. Verified Git state

| Check | Result |
|---|---|
| Branch | `phase1/foundation` |
| HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Upstream | `origin/phase1/foundation` |
| Remote branch HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (matches local) |

Working tree contains expected CP5.2A changes plus pre-existing CP4/CP4.1/CP5.0/CP5.1 changes. No source files were modified during this audit.

---

## 2. Verification summary by area

### 2.1 Promise-based cart contract across every consumer — VERIFIED

| Component/File | Async handling verified |
|---|---|
| `src/context/CartContext.jsx` | `commitCart`, `addToCart`, `removeFromCart`, `updateQuantity`, `clearCart`, `prepareGuestCart` are all `async` functions. All await `mutationQueueRef.current` before reading `cartItemsRef`. |
| `src/context/AuthContext.jsx` | `preserveGuestCartBeforeIdentityChange` is `async` and awaits `loadCartItems()`. `login()` and `signup()` await it before calling Firebase auth. |
| `src/pages/CartPage.jsx` | Consumes `cartItems`, `cartTotals`, `updateQuantity`, `removeFromCart` from `useCart()` — all async-capable context values. |
| `src/components/CartDrawer.jsx` | Same pattern as CartPage — consumes async-capable context values. |
| `src/pages/ProductPage.jsx` | Consumes `addToCart` from `useCart()` — async-capable. |
| `src/components/CategoryGrid.jsx` | Consumes `addToCart` via `onAddToCart` prop — async-capable. |

All consumers receive async-capable functions from the context. Components call them without `await` in some cases (e.g., `onClick={() => addToCart(product)}`), which is acceptable for fire-and-forget UI interactions, but the underlying operations are promise-based.

### 2.2 Mock-provider selection through `compose.js` — VERIFIED

`src/data/compose.js` line 17 explicitly imports `cartProvider` from `./providers/cart/mockAsyncProvider.js`. The comment on line 11 states: "No real Firestore provider is wired in until CP5.2B after Security Rules are verified in CP5.3." The composition boundary is explicit and single-point.

### 2.3 No accidental real Firestore cart operations — VERIFIED

A search across all `src/**/*.js` and `src/**/*.jsx` files for Firestore API calls (`firestore`, `Firestore`, `doc(`, `collection(`, `getDoc`, `setDoc`, `updateDoc`, `deleteDoc`, `onSnapshot`, `writeBatch`, `runTransaction`) returned zero results in application code. The only occurrences of "Firestore" in source are comments in `compose.js` explicitly stating that no real Firestore provider is wired in. **Confirmed: no Firestore cart reads or writes exist.**

### 2.4 A1–A12 synchronous-assumption disposition — VERIFIED

| # | Assumption | Verified disposition |
|---|---|---|
| A1 | `loadCartItems()` returns items synchronously on first render | **Changed.** Now `async`. `cartHydrated` state tracks load completion; UI starts empty and hydrates after load. |
| A2 | `commitCart()` persists and updates state synchronously | **Changed.** Now `async`. Write persists first via `mutationQueueRef`, then state updates. `pendingWrites` tracks in-flight writes. |
| A3 | `addToCart` persists cart and handoff synchronously before `ensureAnonymousSession()` | **Changed.** `commitCart` is awaited, then `persistGuestHandoff`, then `ensureAnonymousSession`. Order preserved. |
| A4 | `saveCartItems` returns `boolean` immediately | **Changed.** Now returns `Promise<boolean>`. |
| A5 | `prepareGuestCart` writes cart and handoff synchronously before auth | **Changed.** Now `async`. `login()`/`signup()` await it. |
| A6 | `cartItemsRef` is synchronous source of truth read immediately after write | **Partially preserved.** `cartItemsRef` is updated within the `commitCart` promise chain after successful write, but reads may occur before write completes (handled by mutation queue serialization). |
| A7 | `cartTotals` computed synchronously from `cartItems` | **Preserved.** `cartTotals` is a `useMemo` derived from `cartItems` state. |
| A8 | `resolveIdentity()` reads `authProvider.getCurrentUser()` synchronously | **Preserved.** `getCurrentUser()` is synchronous once Firebase initialized. |
| A9 | `preserveGuestCartBeforeIdentityChange()` runs synchronously before login/signup | **Changed.** Now `async`. `login()`/`signup()` await it before calling Firebase auth. |
| A10 | Cart matches by strict `item.id` equality; no dedup on read | **Preserved.** Unchanged. |
| A11 | Legacy `cart` key is read-only, never written | **Preserved.** Mock provider never writes to `cart`. `cartStorage.js` never writes to it. |

### 2.5 UID A → UID B hydration race protection — IMPLEMENTED IN CODE, NOT TESTED

The `CartContext.jsx` implementation includes:

- **`cartLoadIdRef`** (line 83): A `useRef` counter incremented on every hydration request via `++cartLoadIdRef.current`.
- **Load-id guard** (lines 221, 228): Each hydration response is checked against `cartLoadIdRef.current` before being applied. Only the latest load's result is applied to state.
- **`currentUidRef`** (line 89): Tracks the UID for which the cart is currently hydrated. Stale responses from a previous UID are discarded because `currentUidRef.current !== uid`.

The `onAuthStateChanged` effect (lines 246-277) calls `hydrateCart(next?.uid)` on UID changes, and `clearVisibleCart` resets `currentUidRef.current = null` (line 135) on customer logout.

**Gap identified:** The implementation code contains the protection mechanism, but there are **no tests** covering:
- UID A → UID B transition during hydration (stale-response prevention)
- Pending mutations completing after an identity change
- Component unmount during async work

This is a test-coverage gap for a security-sensitive behavior.

### 2.6 Pending mutations completing after identity change — IMPLEMENTED IN CODE, NOT TESTED

`mutationQueueRef` serializes all cart mutations through a promise chain. `clearVisibleCart` sets `currentUidRef.current = null`, which causes any pending hydration response to be discarded (the load-id guard rejects it). However:

- **Gap:** There is no test verifying that a pending `commitCart` promise completes safely after a UID change without corrupting the new UID's cart.
- **Gap:** There is no test verifying that `clearVisibleCart` correctly blocks a pending hydration from a previous UID.

### 2.7 Mutation queue behavior under concurrent operations — IMPLEMENTED IN CODE, PARTIALLY TESTED

The `mutationQueueRef` chains all `commitCart` calls sequentially:
```js
mutationQueueRef.current = mutationQueueRef.current.then(async () => { ... });
```

This ensures only one write is in flight at a time. Tests cover sequential add/update/remove operations, but there is **no test** for concurrent (overlapping) mutations where one starts before the previous completes.

### 2.8 Component unmount and stale-response handling — IMPLEMENTED IN CODE, NOT TESTED

The load-id guard (`cartLoadIdRef.current`) prevents state updates after a new hydration has started, which indirectly protects against unmount-during-async-work (a new mount increments the load ID, discarding the old mount's pending response). However:

- **Gap:** There is no test for component unmount during async cart operations.
- **Gap:** The consumer components (CartPage, CartDrawer) do not use `cartHydrated` to show a loading state, so they may briefly show an empty cart during hydration.

### 2.9 CP3 guest-cart handoff, UID binding, recovery — VERIFIED

All CP3 protections are intact in both `CartContext.jsx` and `cartStorage.js`:

| Protection | Implementation location | Verified |
|---|---|---|
| UID-bound guest handoff | `bindGuestHandoffToUid` in `cartStorage.js` | Test passes |
| Foreign UID isolation | `persistGuestHandoff` MISMATCH check | Test passes |
| Explicit recovery | `recoverGuestCart` with UID verification | Test passes |
| Guarded clearing | `clearGuestHandoff` requires `HANDOFF_CLEAR_GUARD` | Test passes |
| Handoff key separation | `cart:handoff` distinct from `cart`/`cart:v2` | Test passes |

Test names supporting CP3 claims:
- `never overwrites a handoff bound to another Firebase Uid`
- `recovers a matching UID-bound handoff explicitly`
- `refuses recovery for a mismatched UID and preserves the handoff`
- `never exposes an unclaimed pending handoff`
- `never overwrites a non-empty cart`
- `is idempotent: a repeated recovery does not duplicate items`
- `clears the visible cart on customer logout but preserves persisted cart`
- `exposes prepareGuestCart and it writes both keys`

### 2.10 CP5.1.2 behavior preservation — VERIFIED

| Requirement | Verified |
|---|---|
| Stable product IDs | Product IDs use canonical `parts-<child>-<slug>` format throughout cart operations |
| Integer-paisa money | `cartTotals` uses `addMoney`/`multiplyMoney` from `money.js`; all values are `amountMinor` integers |
| 99-unit per-product limit | `MAX_QUANTITY_PER_ITEM = 99` enforced in `addToCart` and `updateQuantity` via `splitQuantity` |
| Overflow preservation | `overflowQuantity` stored on line items; `totalOverflowQuantity` in `cartTotals`; visible in cart UI |
| Unresolved legacy entries | `priceStatus` field tracks `resolved`/`unsupported-currency`/`ambiguous-currency`/`invalid`/`missing`; unresolved lines excluded from PKR subtotal |
| No invented tax/shipping | `shipping = createMoney(0)`, `tax = createMoney(0)`; no tax/shipping rows in CartPage/CartDrawer |
| Subtotal-only calculation | `total = addMoney(addMoney(subtotal, shipping), tax)` where shipping/tax are zero |
| Actual product details | `getProductDetail` resolves via stable ID (verified in CP5.1 tests) |
| Unknown product not-found | `getProductDetail` returns null for unknown IDs; ProductPage renders not-found state |

### 2.11 Preservation of `cart`, `cart:v2`, `cart:handoff` — VERIFIED

- **`cart` (legacy v1):** Never written by mock provider or `cartStorage.js`. Read-only fallback when `cart:v2` is absent.
- **`cart:v2` (canonical v2):** Written only by `saveCartItems` → `writeV2ToStorage`. Never cleared or truncated.
- **`cart:handoff` (CP3 guest handoff):** Untouched by cart operations. Only `prepareGuestHandoff`, `bindGuestHandoffToUid`, `clearGuestHandoff` (guarded) interact with it.

### 2.12 Test coverage for security-sensitive and race-sensitive behaviors — PARTIAL

| Behavior | Test exists? | Test name(s) |
|---|---|---|
| Promise-based contract | Yes | `mock async provider contract` (5 tests) |
| Async hydration/loading state | Yes | `starts with an empty cart` |
| Async add/update/remove operations | Yes | `adds a canonical product...`, `increases quantity...`, `removes an item by id` |
| Persistence after operations | Yes | `persists the cart to cart:v2 and restores it...`, `overflow survives persistence and reload` |
| Pending-write state | Partially | `pendingWrites` exposed in context, but no dedicated test |
| Error handling/recovery | Partially | `reports save failures without throwing` (in cartStorage test) |
| **Stale-response prevention (UID A→B)** | **No** | No test for UID transition during hydration |
| **Pending mutations after UID change** | **No** | No test for writes completing after logout |
| **Component unmount during async work** | **No** | No test for unmount during async operations |
| **Concurrent mutations** | **No** | No test for overlapping add/update calls |
| CP3 handoff UID binding | Yes | `binds the handoff to the anonymous UID after sign-in succeeds` |
| CP3 foreign UID isolation | Yes | `never overwrites a handoff bound to another Firebase Uid` |
| CP3 explicit recovery | Yes | `recovers a matching UID-bound handoff explicitly` |
| CP3 guarded clearing | Yes | `refuses to clear without the verified-migration guard` |
| Overflow persistence/reload | Yes | `overflow survives persistence and reload` |
| Unresolved legacy preservation | Yes | `excludes unresolved legacy items from the PKR subtotal` |

---

## 3. Gaps between implementation report and actual evidence

| Report claim | Actual evidence | Gap |
|---|---|---|
| All consumers handle async operations | Components call async functions without awaiting in some event handlers | Minor — fire-and-forget UI pattern is acceptable |
| Stale-response protections tested | Mechanism implemented in code but **no tests** for UID A→B during hydration | **Security-sensitive gap** |
| Pending mutations after identity change protected | Mechanism implemented (`mutationQueueRef` + `currentUidRef`) but **no tests** | **Security-sensitive gap** |
| Component unmount handling | Load-id guard prevents stale updates but **no tests** | Moderate gap |
| Consumer components use cartHydrated | **Not implemented** — CartPage/CartDrawer/ProductPage/CategoryGrid do not reference `cartHydrated`, `pendingWrites`, or `cartError` | UX gap — empty cart flash during hydration |

---

## 4. Full test/build/lint results

| Gate | Result |
|---|---|
| Unit tests | **257 passing** across 15 test files |
| Test files | `mockAsyncProvider.test.js` (18), `CartContext.test.jsx` (30), `cartStorage.test.js` (34), plus 11 other files |
| Production build | **Successful** — `✓ built in 10.27s` |
| Lint | **33 errors / 2 warnings** — exactly matches baseline; no new errors introduced |

---

## 5. Explicit confirmation

- **No Firestore cart reads or writes were performed.** Confirmed by source search — zero occurrences of Firestore API calls in application code.
- **No commits, pushes, merges, or deployments were performed.** HEAD remains `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`.
- **No Firebase Console or Security Rules changes were made.**
- **No `.env`/`.env.local` changes were made.**
- **No dependencies were added.**
- **Working tree preserved exactly.** Only read operations performed during this audit.

---

## 6. Recommended next checkpoint

**CP5.3** — Firestore Security Rules and emulator tests must be deployed and verified before CP5.2B (real Firestore provider implementation) is enabled. The CP5.2A mock provider provides the contract foundation, but real Firestore writes must not occur until rules are verified.

Additionally, the following test gaps should be addressed before CP5.2B:
1. Add tests for stale-response prevention (UID A → UID B during hydration)
2. Add tests for pending mutations completing after UID change
3. Add tests for component unmount during async cart operations
4. Add tests for concurrent mutation handling
5. Update consumer components (CartPage, CartDrawer) to use `cartHydrated` for loading states

---

## 7. Final verdict

**PASS WITH LIMITATIONS**

The CP5.2A implementation correctly implements the asynchronous cart contract with:
- Promise-based provider through `compose.js`
- Mock provider backed by localStorage (no Firestore)
- Async cart operations with mutation queue serialization
- UID-bound hydration with load-id stale-response protection
- CP3 guest handoff security preserved
- CP5.1.2 money/identity/quantity contracts preserved
- 257 tests passing, build successful, lint matches baseline

Limitations preventing a full PASS:
1. **No tests for stale-response prevention** — the `cartLoadIdRef` mechanism is implemented but untested for UID A→B transitions
2. **No tests for pending mutations after identity change**
3. **No tests for component unmount during async work**
4. **Consumer components don't use `cartHydrated`** — may show empty cart flash during hydration

These are test-coverage and UX gaps, not functional defects. The implementation is sound and ready for CP5.3 (Security Rules + emulator tests) once the test gaps are addressed.
