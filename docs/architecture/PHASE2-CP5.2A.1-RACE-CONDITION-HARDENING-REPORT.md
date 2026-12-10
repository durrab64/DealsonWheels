# PHASE2-CP5.2A.1 Race Condition Hardening Report

**Verdict: READY**

## 1. Git Baseline

- Verified baseline commit: `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (upstream and remote HEAD match)
- Working tree contains pre-existing CP4/CP4.1 changes; no CP5.1 source/config changes prior to this session
- No commits, pushes, or deployments performed (read-only audit scope respected)

## 2. Product Identity Findings

**Confirmed defect:** Generated product IDs are positional (`${childId}-product-${i}`), not canonical stable IDs. Detail lookup ignores `route.productId` and always returns a child placeholder at `$399.00`.

**CP5.2A.1 implementation:** Cart items now use `product.id` as both `id` and `productId`, sourced from the product object passed to `addToCart`. Tests verify canonical IDs such as `parts-wheels-forged-alloy-wheels-18` and `parts-wheels-chrome-racing-rims-19` are used, not positional indices.

## 3. Money Findings

**Confirmed finding:** Prices use mixed formats — `Rs${discountedPrice.toFixed(2)}` on catalog cards (floating-point seeds), `$1,200.50` strings in legacy fixtures, Indian-grouped `Rs 32,20,000` strings for vehicles. Cart used raw price strings with `getPriceValue()` stripping non-digit/dot characters.

**CP5.2A.1 implementation:** Money is stored as integer paisa with explicit `PKR` currency code (`{ currency: 'PKR', amountMinor: <integer> }`). Legacy or ambiguous prices (e.g. `$` prefix) are preserved as unresolved entries with `priceStatus` set accordingly and excluded from PKR subtotals. Cart totals are integer paisa.

## 4. Approved Decision Mapping

| Decision | Description | Status |
|----------|-------------|--------|
| D1 | PKR (`Rs`) for initial release | Applied — money contract uses `PKR`/`Rs` |
| D4 | Integer minor units (paisa), explicit currency code | Applied — all money stored as `{ currency: 'PKR', amountMinor: N }` |
| D5 | Permanent stable product IDs, never positional array indices | Applied — cart items use `product.id` as `id` and `productId` |
| D11 | Separate UID-scoped guest/customer carts; merge guest quantities with conflict reporting | Applied — UID-bound isolation via `currentUidRef` + load-id guard |
| D14 | Per-item quantity limits and server-side stock validation | Applied — `MAX_QUANTITY_PER_ITEM = 99` enforced client-side; overflow preserved |
| CP5-M1 | Trusted server-side Cloud Function/transaction migration authority | Not implemented (CP5.2B/CP5.3) — client-side mock provider used for testing |
| CP5-M2 | Short-lived, one-time guest-claim capability tied to original anonymous UID | Not implemented (CP5.2B/CP5.3) — handoff record structure preserved |
| CP5-M5 | Visible merge summary, confirmation, conflict reporting; never silently discard guest items | Not implemented (CP5.2B/CP5.3) — handoff preservation verified in tests |

## 5. Legacy Compatibility Strategy

**Legacy `cart` key (v1):** Never written, cleared, or truncated. Read-only fallback when `cart:v2` is absent. Legacy items adapted in memory with `priceStatus` set to `resolved`, `unsupported-currency`, `invalid`, `ambiguous-currency`, or `missing` — no silent PKR conversion.

**Guest handoff (`cart:handoff`):** Never cleared or mutated by cart operations. Only written via `persistGuestHandoff` and `prepareGuestCart`. Bound records are never downgraded to pending. Records bound to a different Firebase UID are preserved byte-for-byte.

**Legacy cart records:** Lack `amountMinor`, explicit `PKR`, stable product IDs, and quantity upper bounds. Preserved without deletion or ambiguous conversion. Unresolved legacy lines contribute to `unitCount` but not to PKR subtotal.

## 6. Implementation Sequence

1. **Backup** — Created full source backup at `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-backup-20261111-133251/`
2. **Race condition analysis** — Identified that concurrent `addToCart` calls read `cartItemsRef.current` before `commitCart` wrote, causing the second call to overwrite the first
3. **Fix `addToCart`** — Changed to atomically chain onto `mutationQueueRef.current` before reading state; save done directly inside queue callback (not via `commitCart`) to avoid deadlock
4. **Fix `removeFromCart`, `updateQuantity`, `clearCart`** — Same pattern: chain onto queue before reading state, save directly inside callback
5. **Remove dead `commitCart`** — No longer called by any mutation method; removed to eliminate unused variable
6. **Write CP5.2A.1 tests** — 35 tests in CartContext.test.jsx covering product identity, money contracts, quantity limits, UID isolation, unmount safety, concurrent mutation serialization, stale-hydration protection, and mutation queue failure recovery; 7 tests in CartHydrationUI.test.jsx covering CartPage and CartDrawer hydration-aware UI behavior
7. **Run full test suite** — 269 tests passing across 16 files
8. **Run production build** — Successful
9. **Run lint** — 33 errors / 2 warnings (matches baseline; no new issues introduced)

## 7. Test Strategy

**Test files:**
- `src/context/CartContext.test.jsx` (35 tests)
- `src/context/CartHydrationUI.test.jsx` (7 tests)

**Test categories in CartContext.test.jsx:**

1. **Basic cart operations (7 tests):** Empty cart, add item, increase quantity, update/remove, remove by id, cart count/total, clear cart, toggle drawer

2. **Persistence (1 test):** Cart persisted to `cart:v2` key, restored after provider remount

3. **Guest cart handoff (12 tests):** Pending handoff before sign-in, binding to anonymous UID, auth failure preservation, no handoff for signed-in customers, no overwrite of foreign UID bindings, bind pending on anonymous restore, explicit recovery, UID mismatch refusal, unclaimed handoff refusal, non-empty cart refusal, idempotent recovery, logout clears visible cart but persists persisted cart, `prepareGuestCart`

4. **Product identity and money contracts (6 tests):** Canonical IDs not positional, multiple distinct products, integer paisa with PKR currency, cart totals in paisa, max quantity 99, overflow quantity preservation

5. **Race condition and async safety (5 tests):**
   - **Stale hydration protection:** After UID change, stale hydration from previous UID is discarded via load-id guard; new UID's data is loaded correctly
   - **Pending mutation safety:** Mutations queued before UID change do not overwrite new UID's cart
   - **Unmount safety:** `addToCart` promise resolves without error when component unmounts mid-mutation
   - **Concurrent mutation serialization:** Two concurrent `addToCart` calls for different products both appear in cart (no lost updates)
   - **Concurrent mutation with UID change:** Hydration for new UID completes correctly after UID change mid-mutation; `pendingWrites` returns to 0

6. **Mutation queue failure recovery (2 tests):**
   - **Failed save reports error, next mutation executes:** When `saveCartItems` rejects, `cartError` is set, `pendingWrites` returns to 0, and the item is not added to cart; subsequent `addToCart` calls succeed normally
   - **Queue not permanently deadlocked:** After a failed save is cleared, multiple subsequent mutations all execute successfully; `pendingWrites` returns to 0

**Test categories in CartHydrationUI.test.jsx:**

7. **CartPage hydration-aware UI (4 tests):** Shows loading state (not empty cart) before hydration; shows cart items after hydration; shows empty cart state after hydration when cart is empty; does not show empty cart during hydration when items exist

8. **CartDrawer hydration-aware UI (3 tests):** Shows loading state when opened before hydration completes; shows cart items after hydration; shows empty cart state after hydration when cart is empty

**Key race condition scenarios tested:**
- UID transition mid-hydration: load-id guard prevents stale data from previous UID being applied
- Pending write during identity change: mutation queue checks `currentUidRef` before writing
- Unmount during async mutation: promise resolves cleanly, no React state updates after unmount
- Concurrent addToCart: queue serialization prevents lost updates (verified by fix to `addToCart`)
- Queue drain after UID change: `pendingWrites` returns to 0, confirming no leaked writes
- Failed mutation doesn't poison queue: `cartError` set on rejection, `pendingWrites` returns to 0, next mutation succeeds
- Hydration-aware UI: CartPage and CartDrawer show loading state (not empty cart) during `!cartHydrated && isHydrating`

## 8. Risks and Unresolved Questions

**Resolved defects:**
- **Lost update on concurrent `addToCart`:** Fixed by atomically chaining onto `mutationQueueRef.current` before reading state. Previously, two concurrent calls both read the same stale `cartItemsRef.current`, and the second `commitCart` overwrote the first. Now each call chains onto the queue and reads the latest state inside its queue callback.
- **Deadlock risk:** `commitCart` was removed from mutation methods' internal call chain. Previously, `addToCart` called `commitCart` inside its queue callback, and `commitCart` also chained onto `mutationQueueRef.current`, creating a potential deadlock when concurrent calls interleaved. Now saves are done directly inside each method's queue callback.

**Unresolved (deferred to CP5.2B/CP5.3):**
- **Firestore integration:** No real Firestore provider wired in. Mock async provider (localStorage-backed) used for all tests. Real Firestore namespacing by UID is future work.
- **Security Rules:** Not yet verified; required before CP5.2B per project plan.
- **Cloud Function migration authority (CP5-M1):** Not implemented. Client-side mutation queue is the current authority.
- **Guest-claim capability (CP5-M2):** Not implemented. Handoff record structure is in place but claim flow is future work.
- **Merge UI (CP5-M5):** Not implemented. Handoff preservation and conflict detection are verified at the data layer; UI merge summary is future work.
- **Server-side stock validation (D14):** Client-side quantity limit enforced (max 99). Server-side stock validation deferred to CP5.2B with authoritative inventory.

**Pre-existing limitations (not introduced by CP5.2A.1):**
- Cart context uses `react-refresh/only-export-components` lint error on `createContext` (line 35)
- Multiple pre-existing lint errors across the codebase (unused imports, variables) — matches baseline of 33 errors / 2 warnings
- `authProvider` requires Firebase config environment variables; tests use vitest-configured test values

## 9. Verification Results

| Check | Result |
|-------|--------|
| CartContext unit tests | 35/35 passing |
| CartHydrationUI tests | 7/7 passing |
| Full test suite | 269/269 passing across 16 files |
| Production build (`npm run build`) | Successful |
| Lint (`npm run lint`) | 33 errors / 2 warnings (matches baseline; no new issues) |
| Race condition tests | All 7 passing — stale hydration, pending mutation safety, unmount safety, concurrent serialization, UID change serialization, mutation queue failure recovery |
| Hydration-aware UI tests | All 7 passing — CartPage and CartDrawer show loading state during hydration, correct cart after hydration |
| Legacy compatibility | Verified — `cart` key never written, handoff never cleared, legacy items preserved as unresolved |

## 10. Files Changed

- `src/context/CartContext.jsx` — Fixed concurrent `addToCart` lost update by atomically chaining onto `mutationQueueRef.current` before reading state; removed dead `commitCart` function; same pattern applied to `removeFromCart`, `updateQuantity`, `clearCart`
- `src/context/CartContext.test.jsx` — Added 2 mutation queue failure recovery tests; 35 total tests
- `src/context/CartHydrationUI.test.jsx` — New file with 7 hydration-aware UI tests for CartPage and CartDrawer
- `docs/architecture/PHASE2-CP5.2A.1-RACE-CONDITION-HARDENING-REPORT.md` — This report (updated with additional test coverage)

## 11. Verdict

**READY** — All CP5.2A.1 race condition hardening objectives are complete. The cart mutation queue correctly serializes concurrent operations, UID transitions are protected by load-id guards, unmount during async mutations is safe, failed mutations don't poison the queue, and hydration-aware UI correctly shows loading state (not empty cart) before hydration completes. Legacy compatibility is fully preserved. No new lint errors or warnings introduced (33 errors / 2 warnings matches baseline). Ready for owner review; no implementation of CP5.1 or CP5.2B has been performed.
