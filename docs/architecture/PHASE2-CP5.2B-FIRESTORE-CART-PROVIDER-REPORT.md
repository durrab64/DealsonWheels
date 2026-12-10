# PHASE2-CP5.2B — Firestore Cart Provider Report

**Verdict: READY**

**Date:** 2026-11-11
**Branch:** `phase1/foundation` (HEAD `ea2f4b0` at start of checkpoint)
**Change class:** Application source + new emulator integration tests. No commits, no pushes, no deployments.

---

## 1. Git baseline

| Check | Result |
|---|---|
| Branch | `phase1/foundation` |
| HEAD | `ea2f4b0 docs(cp3): clarify release commit verification` |
| Working tree | Pre-existing CP4/CP4.1/CP5.0–CP5.2A.1 changes present; no commits or pushes performed in this checkpoint |
| Deployment state | CP5.3 rules already deployed to `dealsonwheels-92e55` (CP5.3.1); nothing redeployed here |

## 2. Backup

| Item | Value |
|---|---|
| Location | `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-backup-cp5.2b-20261111\` |
| Contents | `src\`, `docs\`, `firestore.rules`, `firebase.json` (110 files) |
| Integrity | `firestore.rules` SHA256 in backup equals repo copy: `32A0521A27D3AB615C1C8D49CA6E1A545A3E93C5457F586054414177620E8B2B` |

## 3. Architecture inspection (summary)

- CP5.2 plan §6/§7: approved schema is `carts/{uid}` metadata + `carts/{uid}/items/{productId}` lines; integer-paisa PKR; quantity 1–99 with preserved overflow; legacy lines preserved; transactional, UID-scoped writes.
- CP5.2A/CP5.2A.1: async provider contract (`loadCartItems`, `saveCartItems`, `addOrUpdateCartLine`, `removeCartLine`, `clearCartLines`, `subscribeToCart`) and the CartContext mutation queue (operations chain onto `mutationQueueRef.current`; saves occur inside queue callbacks).
- CP5.3/CP5.3.1: `firestore.rules` deployed; whitelisted cart metadata keys and item keys, PKR money validation, quantity bounds, `uid` immutability, default-deny for all other collections.

No competing schema was invented; the provider persists exactly the fields the deployed rules whitelist.

## 4. Files changed

| File | Status | Purpose |
|---|---|---|
| `src/data/providers/cart/firestoreProvider.js` | New | Real Firestore cart provider implementing the CP5.2A contract |
| `src/firebase/firestore.js` | Rewritten | Lazy Firestore client (`getFirestoreDb()`), emulator auto-connect via `VITE_FIRESTORE_EMULATOR_HOST` |
| `src/data/compose.js` | Modified | Provider selection: `VITE_CART_PROVIDER=mock` → mock provider; unset → Firestore provider |
| `vitest.config.js` | Modified | Adds `VITE_CART_PROVIDER: 'mock'` so all 269 jsdom tests keep the deterministic mock provider |
| `firebase.json` | Modified | Adds Auth emulator (`auth: { port: 9099 }`) for local integration tests only |
| `src/data/providers/cart/firestoreProvider.emulator.test.js` | New | 15 emulator-backed integration tests |
| `src/data/firestore.rules.test.js` | Modified | Emulator-presence probe; suite skips cleanly (instead of erroring) when the emulator is not running |
| `docs/architecture/PHASE2-CP5.2B-FIRESTORE-CART-PROVIDER-REPORT.md` | New | This report |

The mock (`mockAsyncProvider.js`) and localStorage providers are untouched and remain selectable for tests and offline development.

## 5. Schema (as persisted by the provider)

**Metadata document `carts/{uid}`** (whitelisted by rules):

```
schema: 'dealsonwheels.cart', version: 2, currency: 'PKR', uid,
identityType: 'anonymous' | 'customer',
itemCount, unitCount, totalOverflowQuantity,
unresolvedLineCount, resolvedLineCount,
updatedAt, syncedAt, pendingWrites, lastError
```

**Line document `carts/{uid}/items/{productId}`** (whitelisted by rules):

```
productId (catalog: equals doc ID; legacy: null),
source: 'catalog' | 'legacy',
name, description, image,
quantity: int 1..99, overflowQuantity: int >= 0,
unitPrice: null | { currency: 'PKR', amountMinor: int >= 0 },
legacyPrice: null | string,
priceStatus: 'resolved' | 'unsupported-currency' | 'ambiguous-currency' | 'invalid' | 'missing',
priceStatusDetail, addedAt: int, updatedAt: int
```

Mapping rules:

- Context item `id` is reconstructed from the document ID on read (stable product identity, D5).
- Legacy/unresolved entries are detected via `source === 'legacy'`, `productId == null`, or an `id` beginning with `__legacy__`; they persist with `productId: null` and are never discarded or price-converted (CP5.1.2).
- Transient fields (`mergeKey`, `guestQuantity`, `customerQuantity`) and original catalog extras (e.g. `price`) are intentionally not persisted; the canonical money fields are `unitPrice` / `legacyPrice` / `priceStatus`. The cart UI uses only persisted fields.

## 6. Provider behavior

- **UID isolation:** every operation resolves `authProvider.getCurrentUser()` and touches only `carts/{uid}`. The uid is captured at operation start and re-verified inside the write transaction; an identity change aborts with `cart-provider-identity-changed` instead of writing another user's cart. No cross-user fallback exists.
- **Unauthenticated:** loads resolve `[]`; saves reject `cart-provider-unauthenticated`. Guest persistence continues to flow through the CP3 localStorage handoff until an authenticated identity exists.
- **Transactional whole-cart saves:** `saveCartItems(items)` runs in `runTransaction`. The delete set is computed from a fresh items read executed per retry attempt, and a transactional read of the metadata document `carts/{uid}` acts as the serialization point — every save writes it, so concurrent saves conflict and retry rather than silently overwriting one another.
  - Design note: `transaction.get()` on a collection query throws in the Firebase JS SDK Node build (`Cannot read properties of undefined (reading 'path')`), verified by a minimal repro. The metadata-document serialization pattern was adopted because `transaction.get(docRef)` works. This is an SDK limitation, not a security property.
- **Validation before write:** `prepareItemDoc` mirrors the deployed rules (quantity integer 1–99, non-negative integer `overflowQuantity`, PKR-only `unitPrice` integer paisa, whitelisted `priceStatus`, stable doc ID). Invalid data rejects with `invalid-cart-item…` before any write.
- **Permission-denied / network errors** propagate as rejections; `cartStorage` converts them to `false` and the CartContext mutation queue records the failure without poisoning subsequent mutations.
- **Subscription:** `subscribeToCart(uid, callback)` uses `onSnapshot` on `carts/{uid}/items` and returns an unsubscribe function. It is bound to the uid passed in; callers must resubscribe on identity change (no silent listener reuse). CartContext does not yet consume it (see limitations).
- **Line helpers:** `addOrUpdateCartLine(uid, productId, line)`, `removeCartLine(uid, productId)`, `clearCartLines(uid)` verify the uid matches the current identity, then route through the same transactional save.
- **Composition:** `compose.js` selects the provider once; UI components and repositories never touch Firestore directly.

## 7. Emulator integration tests and results

**Runner:** `firebase emulators:exec --only firestore,auth --project demo-test "npx vitest run …"` (real Firestore Emulator + real Auth Emulator + local `firestore.rules`; no mocked authorization logic). Tests are skipped automatically when the emulators are not running, so plain `npm test` stays green.

**Results: 15/15 passed** (plus the CP5.3 rules suite: 30/30 in the same session; combined run below).

| # | Scenario | Result |
|---|---|---|
| 1 | Load empty authenticated cart | Pass |
| 2 | Create and persist cart items (metadata + line docs verified) | Pass |
| 3 | Reload and restore the same cart (catalog + legacy round-trip) | Pass |
| 4 | Update quantity | Pass |
| 5 | Remove an item (stale document deleted) | Pass |
| 6 | Clear a cart | Pass |
| 7 | UID A / UID B isolation (empty fallback load, rules-denied cross-read, rules-disabled verification of untouched data) | Pass |
| 8 | Anonymous vs customer carts independent (`identityType` verified) | Pass |
| 9 | Reject invalid money/quantity (0, 1.5, 100, USD, fractional paisa) + raw rules denial | Pass |
| 10 | Permission-denied handling (signed-out save rejects; cross-uid helper refuses) | Pass |
| 11 | Authentication change during pending operation aborts the save | Pass |
| 12 | Unsubscribe listeners correctly (no callbacks after unsubscribe) | Pass |
| 13 | Failed writes do not poison subsequent saves | Pass |
| 14 | CP3 guest handoff preserved into the Firestore-backed cart (incl. overflow preservation and clear-guard) | Pass |
| 15 | Concurrent whole-cart saves commit exactly one whole-cart state (no partial merge/resurrection) | Pass |

Combined emulator run (both suites in one `emulators:exec` session): **45/45 passed**.

## 8. Security review findings

| Area | Finding | Status |
|---|---|---|
| Cross-UID access | Provider only addresses `carts/{currentUid}`; uid re-verified inside the transaction; cross-user reads rules-denied (test 7) | Fixed |
| Listener reuse across identities | `subscribeToCart` binds to the explicit uid argument; no auto-follow of identity changes | Fixed |
| Client-controlled ownership | `uid`/`identityType` written from `authProvider.getCurrentUser()`, never from cart payload | Fixed |
| Invalid data | Provider pre-validates to rules-equivalent constraints; rules independently reject raw bad writes (tests 9, 13) | Fixed |
| Default deny | No rules changes in this checkpoint; all non-cart paths remain denied | Preserved |
| **Rules version 1 warning** | Inspected (see below) | No concrete concern |
| SDK transaction-query bug | Worked around via metadata-doc serialization; logged as design note | Mitigated |

### Rules version 1 warning (CP5.2B inspection, per instructions)

The deployed rules compile as `rules_version = '1'` because the file omits the `rules_version = '2';` header. Analysis:

- The ruleset uses no v2-only features: no `exists()`/`getAfter()`/`list` calls, no recursion, no cross-document rules logic. All conditions are evaluated purely against `request` and `resource`, which behave identically in v1 and v2.
- Therefore the warning creates **no concrete compatibility or security concern** for this ruleset; it is future-proofing housekeeping (v2 also raises service-call limits relevant to more complex future rules).
- Per the checkpoint boundary, the rules were **not** changed or redeployed. Recommendation: add `rules_version = '2';` at the top of `firestore.rules` in a future checkpoint, re-run the 30 rules tests, and redeploy.

## 9. Full application verification

| Check | Result |
|---|---|
| Application test suite (`npm test`, no emulator) | **269/269 passed**, 18 files (45 emulator-only tests skip cleanly) |
| Firestore Security Rules tests (emulator) | **30/30 passed** |
| Firestore provider integration tests (emulator) | **15/15 passed** |
| Production build (`npm run build`) | Successful |
| Lint (`npm run lint`) | **33 errors / 2 warnings — exactly the established baseline**; no new issues |

## 10. Limitations and dependencies

| Limitation | Detail |
|---|---|
| No localStorage→Firestore migration | Existing `cart:v2` data is not auto-migrated (CP5-M1 reserves migration authority for trusted server-side code). A guest's local cart survives via the CP3 handoff and is persisted to Firestore on recovery. |
| First-add before auth | The first `addToCart` before an anonymous session exists cannot persist to Firestore (rejects `cart-provider-unauthenticated`); the item stays in memory and in the handoff, and `recoverGuestCart`/`ensureAnonymousSession` completes persistence. Deep guest-flow automation is CP5-M1/M2 territory. |
| CartContext listener wiring | `subscribeToCart` is implemented and emulator-tested but not yet consumed by CartContext; hydration still uses one-shot `loadCartItems`. Real-time listener integration (with per-identity resubscription) is future work. |
| Line-level helpers unused by context | `addOrUpdateCartLine` / `removeCartLine` / `clearCartLines` are implemented and tested but CartContext still uses whole-cart `saveCartItems` (preserving CP5.2A.1 queue behavior). |
| Transient fields not persisted | `mergeKey` / `guestQuantity` / `customerQuantity` / catalog extras are dropped on save by design (rules whitelisting). |
| Offline behavior | Firestore offline persistence (multi-tab cache) is not enabled; offline writes fail and surface as save failures. Mock provider remains available for offline development via `VITE_CART_PROVIDER=mock`. |
| Rules version header | v1 warning analyzed; no functional concern; header bump deferred (see §8). |
| Emulator requirement | Provider integration tests need the Firestore + Auth emulators (`firebase emulators:exec --only firestore,auth`); they skip automatically otherwise. |

## 11. Final Git status (no commits, no pushes)

Untracked (new in this checkpoint): `src/data/providers/cart/firestoreProvider.js`, `src/data/providers/cart/firestoreProvider.emulator.test.js`, and this report. Modified in this checkpoint: `src/data/compose.js`, `src/firebase/firestore.js`, `vitest.config.js`, `firebase.json` (auth emulator entry), `src/data/firestore.rules.test.js` (skip guard).

All other modified/untracked entries are pre-existing CP4/CP4.1/CP5.0–CP5.3.1 working-tree changes, preserved untouched. `.env.local` was not read or modified; no secrets were printed.

## 12. Verdict

**READY** — The real Firestore cart provider is implemented, wired through the composition layer, and verified with 15 emulator-backed integration tests (45/45 combined with the CP5.3 rules suite) against the actual Firestore and Auth emulators and the deployed-rule-equivalent local rules. UID isolation, money/quantity validation, guest handoff preservation, permission-denied handling, identity-change aborts, listener cleanup, failure recovery, and concurrent-save safety are all demonstrated. The standard suite remains at 269/269, the build succeeds, and lint matches the baseline exactly. Ready for owner review; no commits, pushes, or deployments were performed.
