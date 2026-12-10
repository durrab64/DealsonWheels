# Deals on Wheels — Phase 2 CP5.0: Firestore Cart Readiness & Implementation Plan

**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch:** `phase1/foundation`  
**Verified HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`  
**Firebase project (owner-supplied):** `dealsonwheels-92e55`  
**Date:** 2026-11-10  
**Mode:** Strictly read-only architecture audit and implementation planning. No Firestore write, test account, Firebase Console change, rules deployment, application change, dependency installation, commit, push, merge, or deployment occurred.

> **Secrets:** No environment-variable value, API key, credential, token, or email address is reproduced in this report. `.env.local` was not opened for content and remains untracked and ignored.

---

## 1. Final verdict

**READY WITH OWNER DECISIONS**

The proposed target architecture is technically sound and compatible with the existing provider abstraction, but it is **not ready for implementation** until the owner resolves the decisions in Section 8. The blockers are product/data decisions, not a fundamental technical dead end.

The decisive findings are:

1. The current cart is a **browser-global `localStorage` array**, not a UID-scoped cart. Preserving that key across customer logout can expose a previous customer's cart after a reload. This is a real isolation defect for the proposed Firestore model and must be corrected, not merely wrapped.
2. The existing guest handoff is intentionally **bound to the anonymous UID** and is not reassigned on existing-account login. That is correct for CP3, but it means the guest cart becomes inaccessible to the customer UID after login unless CP5 adds a server-mediated or otherwise recoverable cross-UID migration path.
3. A Firestore cart cannot be finalized while **D5 (stable product identity)**, **D11 (cart scoping/merge)**, **D14 (quantity/stock)**, and **D1/D4 (currency/money)** remain open.
4. The current synchronous provider contract cannot support Firestore without an explicit asynchronous hydration and synchronization design.
5. No Firestore rules, indexes, Firebase CLI, emulator harness, or rules-testing dependency exists. These are implementation prerequisites, not CP5.0 defects.

No owner decision was changed, inferred, or approved by this report. All recommendations below are explicitly **recommended defaults, not approvals**.

---

## 2. Git and working-tree baseline

### 2.1 Repository state

| Check | Result |
|---|---|
| Repository | `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808` |
| Branch | `phase1/foundation` |
| HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` — matches expected |
| Upstream | `origin/phase1/foundation` |
| Remote branch HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` — matches local |
| CP5 source/config changes | None |
| CP5 Firestore writes | None |
| CP5 Console changes | None |
| CP5 rules deployment | None |
| CP5 dependency changes | None |

The working tree contains **pre-existing CP4/CP4.1 work**, not CP5 work:

```text
 M docs/architecture/PHASE2-CP4-FIREBASE-PROJECT-SETUP.md
 M src/components/AuthModal.css
 M src/components/AuthModal.jsx
?? docs/architecture/PHASE2-CP4-FIREBASE-READINESS-REPORT.md
?? docs/architecture/PHASE2-CP4-RUNTIME-VERIFICATION-REPORT.md
?? docs/architecture/PHASE2-CP4.1-AUTH-UX-REPORT.md
?? src/components/AuthModal.test.jsx
```

This CP5 report adds one untracked documentation file:

```text
?? docs/architecture/PHASE2-CP5-FIRESTORE-CART-READINESS-REPORT.md
```

No file above was staged, committed, reverted, or modified by CP5.0 except the new report itself.

### 2.2 Baseline verification

The delivered baseline was re-verified during this checkpoint:

| Check | Command | Result |
|---|---|---|
| Tests | `npx vitest run --reporter=dot` | **11 files, 160 tests passed, 0 failed** |
| Production build | `npm run build` | **Successful**, 2,146 modules transformed |
| Lint | `npm run lint` | **33 errors / 2 warnings**, unchanged from CP4 baseline |
| Lint exit code | `npm run lint` | Non-zero due to existing debt, as expected |
| `.env.local` | File hash only | Present, ignored, untracked, unchanged; contents not printed |

The lint output was not suppressed, filtered from the project, or “fixed” by this checkpoint. The same pre-existing 33 errors / 2 warnings remain.

---

## 3. Current architecture findings

### 3.1 Provider and repository topology

Current source composition:

```text
src/data/compose.js
  ├─ catalogProvider  → staticProvider
  ├─ vehicleProvider  → staticProvider
  ├─ cartProvider     → localStorageProvider
  └─ authProvider     → firebaseAuthProvider
```

`src/data/cartStorage.js` is the persistence adapter boundary. It imports `cartProvider` from `compose.js` and re-exports:

- `CART_STORAGE_KEY` (`cart`)
- `GUEST_HANDOFF_KEY` (`cart:handoff`)
- `loadCartItems()`
- `saveCartItems(items)`
- handoff prepare/bind/status/recover/clear functions

The current cart provider contract is **synchronous**:

```text
CART_STORAGE_KEY: 'cart'
loadCartItems(): Array<object>
saveCartItems(items: Array<object>): boolean
```

`CartContext` calls `loadCartItems()` in a `useState` initializer and `saveCartItems()` synchronously inside `commitCart()`. This is incompatible with Firestore's asynchronous reads, writes, transactions, and listeners without an explicit adapter redesign.

### 3.2 `CartContext` behavior

`src/context/CartContext.jsx` currently:

- Initializes state directly from `loadCartItems()`.
- Keeps `cartItemsRef` as the synchronous source of truth for immediate mutations.
- Persists through `commitCart()` before updating React state.
- Creates an anonymous Firebase session lazily on `addToCart()`, after the cart and handoff are written.
- Prepares and binds the guest handoff before identity-changing authentication.
- Clears only the **visible** cart on customer logout; the persisted `cart` key survives.
- Exposes explicit `prepareGuestCart()`, `recoverGuestCart()`, and `getGuestCartRecoveryStatus()`.
- Does **not** subscribe to Firestore or to any cross-tab storage event.

Cart totals and counts are computed in the context from the flat item snapshots. `getPriceValue()` strips all non-digit/dot characters from price strings, so mixed `Rs`/`$` values are not represented as a typed money value.

### 3.3 Cart item shape

The current persisted cart is an array of flat product snapshots:

```js
[
  {
    id: "wheels-product-0",
    name: "Forged Alloy Wheels 18\"",
    description: "...",
    image: "/images/wheels/...",
    icon: ReactComponent,       // present in memory, dropped by JSON
    originalPrice: "Rs399.99",
    price: "Rs299.99",          // or "$399.00" from detail page
    discount: 25,
    rating: 4.8,
    reviewCount: 234,
    quantity: 1
  }
]
```

Important characteristics:

- Product IDs are **positional/generated**: `${childId}-product-${i}`.
- The same logical product can have different prices depending on whether it was added from a card or the detail page.
- `ProductPage` ignores `productId` and always returns a detail placeholder priced at `$399.00`.
- `icon` is a React component and therefore not serializable to Firestore or any JSON transport.
- Quantity has no upper bound and `updateQuantity()` can write values that the read normalizer would later change.
- `price` is validated at neither read nor write. Missing or malformed prices can produce `0` or `NaN` totals.

These are directly relevant to a Firestore schema and to any guest-to-customer merge by product identity.

### 3.4 Guest cart handoff and recovery

The current handoff design is materially stronger than the original CP3 baseline:

- Separate key: `cart:handoff`.
- Versioned schema: `dealsonwheels.guest-cart-handoff`, version 1.
- `state` is `pending` or `bound`.
- `pending` records have `firebaseUid: null` and are **never recoverable**.
- `bound` records require a non-empty Firebase UID.
- A bound record is never rebound to a different UID.
- Recovery requires an authenticated UID, an exact UID match, a non-empty handoff, and an empty visible cart.
- Recovery does not clear or mutate the handoff.
- `clearGuestHandoff()` refuses to run without `HANDOFF_CLEAR_GUARD`, a code-level token reserved for a future verified migration.
- `AuthContext` prepares the handoff before login/signup.
- The recovery UI is explicit and user-triggered, not automatic.

This satisfies the CP3 remediation intent for Firebase-identity isolation. It does **not** solve cross-UID migration, and it does not remove the accepted shared-browser-profile limitation for a handoff written before a UID exists.

### 3.5 Authentication lifecycle

`AuthContext` currently:

- Loads a transitional persisted user profile from `localStorage['user']`.
- Initializes Firebase Auth and treats Firebase state as authoritative once available.
- Creates anonymous sessions only on first cart add, never on page load.
- Uses Firebase Auth `local` persistence, so sessions survive reloads and browser restarts.
- Supports email/password login and signup.
- Uses `linkWithCredential()` for anonymous-to-email signup, preserving the UID.
- Uses `signInWithEmailAndPassword()` for existing-account login, which replaces the anonymous session with the customer session.
- Clears the visible cart on customer logout but preserves the persisted cart key and the handoff.
- Exposes password reset, but that path does not touch cart ownership.

The existing-account login path is the migration-critical path: the guest cart is bound to the anonymous UID, while the new session has the customer UID. The customer cannot recover the handoff because recovery intentionally rejects UID mismatch.

### 3.6 Firebase initialization and configuration

`src/firebase/config.js` initializes only the Firebase **App**:

```js
import { initializeApp } from "firebase/app";
export const app = initializeApp(firebaseConfig);
```

There is no Firestore import, no `getFirestore()`, no emulator connection, and no Firestore provider. The `firebase` package is already a direct dependency (`^13.2.0`), and Firestore SDK files are present in `node_modules`, but application code does not use them.

No tracked Firebase deployment configuration exists:

- No `firebase.json`
- No `firestore.rules`
- No `firestore.indexes.json`
- No `.firebaserc`
- No `storage.rules`

### 3.7 Tests and test infrastructure

The current suite has 160 tests. Cart-related coverage includes:

- Persistence/restore and quantity behavior.
- Pending handoff written before anonymous sign-in.
- Binding to anonymous UID after sign-in.
- Failure preservation.
- Customer handoff refusal.
- Foreign-UID non-overwrite.
- Explicit recovery, mismatch denial, unclaimed denial, non-empty-cart denial.
- Idempotent recovery.
- Logout preserves persisted cart and handoff.

All Firebase calls in tests are mocked. There are **no Firestore tests**, no Firestore emulator tests, and no rules tests.

### 3.8 Exact gaps that must change for Firestore

| Gap | Why it matters |
|---|---|
| Synchronous cart contract | Firestore reads/writes are asynchronous; `useState(loadCartItems)` and synchronous `saveCartItems` cannot represent pending/error/remote state. |
| Browser-global active cart key | `localStorage['cart']` is not UID-scoped. It can survive logout and be loaded after a different user signs in or reloads. This violates the owner requirement that different users never see one another's cart. |
| No UID-scoped local cache | A future Firestore implementation still needs a resilient local mirror or pending guest store; it must be keyed by UID or explicitly guest-pending, not shared globally. |
| No cross-UID migration path | Existing-account login strands the anonymous handoff under the anonymous UID. A customer cannot merge it under current rules. |
| No Firestore security rules | Client-side UID checks are not a security boundary. Cross-user access must be denied by rules. |
| Unstable product identity | Positional IDs cannot reliably identify the same product across regeneration, cart migration, or merge. |
| Unresolved money representation | Price strings and mixed currencies cannot be validated or merged safely. |
| No quantity policy | Rules, merge caps, duplicate handling, and stock behavior cannot be finalized. |
| No Firestore provider/repository | UI must not import Firestore; a provider behind `compose.js`/repository is required. |
| No rules/emulator tooling | Rules cannot be tested or deployed safely from the current checkout. |
| No cross-tab/remote synchronization | Two tabs can overwrite each other under the current local model; Firestore transactions/listeners must define the conflict behavior. |

### 3.9 Critical current-behavior finding: logout/reload isolation

The current logout behavior preserves `localStorage['cart']`. On the next mount, `CartContext` initializes from that key regardless of the current Firebase user. Therefore a customer’s persisted cart can reappear after reload even when a different customer signs in later on the same browser profile, unless the cart is manually cleared first. The UI clears the *visible* cart at logout, but that does not make the persisted value UID-scoped.

This is not merely a Firestore migration detail. It is an existing isolation gap that CP5 must close. A Firestore cart with UID-scoped rules does not fix it if the local cache remains browser-global and is loaded first.

---

## 4. Target architecture assessment

### 4.1 Requirement-by-requirement assessment

| Target requirement | Assessment | Required design response |
|---|---|---|
| Firestore cart documents keyed by Firebase Auth UID | **Compatible, not implemented** | Add a Firestore cart provider using `carts/{uid}`. |
| Anonymous users access only their own guest cart | **Achievable** | Rules require `request.auth.uid == uid`; guest UID comes from Firebase Anonymous Auth. |
| Authenticated customers access only their own cart | **Achievable** | Same ownership rule; no client-supplied owner field is trusted. |
| Customer cart persists across logout and browser restarts | **Achievable** | Firestore is authoritative; local cache must be UID-scoped. Never delete the cart document on logout. |
| Guest handoff recoverable until migration verified | **Partially present** | Keep `cart:handoff` and/or add a server-side migration record. Do not clear until read-back verification succeeds. |
| Cart access behind repository/provider abstraction | **Partially present** | Current provider is synchronous; introduce an async repository/provider and keep UI on `CartContext`. |
| UI must not access Firestore directly | **Current pattern supports this** | Only `src/data/` providers/repositories may import Firestore. |
| No client-controlled ownership or admin privileges | **Achievable** | Derive ownership from `request.auth.uid`; prohibit client writes to `role`, `ownerUid`, timestamps, and admin fields. |
| Writes validated by Security Rules | **Achievable but not with a naive array document** | Prefer per-item documents so each line can be validated. Firestore Rules cannot loop over an arbitrary array. |
| Guest-to-customer migration atomic or recoverable | **Not achievable safely with client-only rules after cross-UID login** | Use a trusted Cloud Function transaction, or accept a weaker client-mediated fallback explicitly. |
| Never silently lose items | **Design requirement** | Merge transactionally, retain source until verified, surface conflict/cap messages, and make retries idempotent. |
| Offline/interrupted recovery | **Requires an explicit policy** | Keep a durable local handoff/intent; do not enable Firestore offline cache until conflict semantics are approved. |

### 4.2 Recommended conceptual model

**Recommended default, not approved:**

```text
carts/{uid}                         // cart metadata / revision
  schemaVersion: 1
  createdAt: <server timestamp>
  updatedAt: <server timestamp>
  revision: <integer>
  migrationState?: "pending" | "merging" | "verified"

carts/{uid}/items/{productId}       // one line per stable product id
  productId: string                 // must equal the document id
  name: string                      // display snapshot
  imageUrl: string | null
  unitPrice: { currency, amountMinor }   // pending D1/D4
  quantity: integer                 // 1..max, pending D14
  addedAt: <timestamp>
  priceCapturedAt: <timestamp>
  updatedAt: <server timestamp>

cartMigrations/{migrationId}        // server-owned migration audit/intent
  sourceUid: string
  targetUid: string | null
  state: "pending" | "merged" | "verified" | "failed"
  sourceRevision: integer
  capabilityHash: string
  createdAt / updatedAt: <server timestamp>
```

**Why per-item documents rather than one array document:**

- Security Rules can validate each item document's fields, quantity, and `productId == itemId`.
- A product can appear at most once per cart because the product ID is the document ID.
- A merge is a bounded transaction over at most the cart's line count.
- A single document with an `items` array cannot be deeply validated by Firestore Rules, because Rules cannot loop over an arbitrary list. A single-document design would push validation into a trusted server or accept weaker rule coverage.

If the owner prefers a single document for simplicity, that choice should be explicit and accompanied by server-side validation or an accepted rule-coverage limitation.

### 4.3 Provider/repository contract

The current synchronous contract cannot be retained. **Recommended default, not approved:**

```text
cartProvider:
  CART_PROVIDER: 'firestore'
  loadCart(uid): Promise<{ items, revision, updatedAt }>
  subscribeCart(uid, onChange, onError): unsubscribe
  commitCart(uid, items, expectedRevision): Promise<{ ok, revision, reason? }>
  clearCart(uid): Promise<{ ok, reason? }>
```

`CartContext` should continue to expose the same UI-facing shape (`cartItems`, `addToCart`, `removeFromCart`, `updateQuantity`, `clearCart`, `cartCount`, `cartTotal`, recovery APIs), plus explicit hydration/sync state such as `isCartHydrated` and `syncError` if the UI needs to communicate pending writes. UI components must not import Firestore or the provider.

Persistence behavior:

- Local writes are optimistic for responsiveness.
- A failed Firestore write must not silently claim success. The UI needs a retryable sync state.
- On UID change, discard the old UID's in-memory visible state and load the new UID's cart. Never show the previous user's remote data while the new load is pending.
- On logout, clear the visible cart, remove or isolate the UID-scoped local cache, and **do not delete** the Firestore cart.
- On reload, wait for Firebase Auth restoration before deciding which cart to load.
- Cross-tab updates should be reconciled with `onSnapshot`; write conflicts should use a transaction/revision check.

### 4.4 Authentication integration

Current `AuthProvider` wraps `CartProvider`, so the cart layer can consume the auth lifecycle. The implementation should:

- Wait for `isLoading === false` before loading a UID cart.
- Treat a signed-out visitor as guest-pending, with no Firestore document until a UID exists.
- On first add, persist locally, create the anonymous session, then flush to `carts/{anonymousUid}`.
- On anonymous-to-customer signup via `linkWithCredential`, the UID is unchanged: the same cart is already the customer's cart, subject to migration verification/cleanup.
- On existing-account login, the UID changes: do not attempt to read the guest cart directly under the customer session. Use the migration path.
- On logout, preserve the Firestore document but clear the visible cart and do not rehydrate the old local cache for a different UID.

### 4.5 Guest-to-customer migration

The existing local handoff is necessary but not sufficient for cross-UID migration. Two implementation options exist.

#### Option A — Trusted Cloud Function with a migration intent (recommended)

1. While the guest is still anonymous, callable function creates `cartMigrations/{migrationId}` with `sourceUid = request.auth.uid` and a random capability token stored only as a hash server-side.
2. The client stores the migration ID and capability locally (UID-scoped), not in the cart document.
3. The user signs in. The customer UID becomes the target.
4. The client calls `completeCartMigration(migrationId, capability)`.
5. The function verifies the capability hash, binds `targetUid = request.auth.uid`, reads `carts/{sourceUid}` with Admin SDK, and merges into `carts/{targetUid}` in a transaction.
6. The function marks the migration `merged`, then a read-back verification marks it `verified`.
7. Only after verification may the local handoff be cleared and the source cart be eligible for cleanup.

This provides atomic destination writes, idempotent retries, an audit trail, and protection against another user claiming a guest cart by guessing a UID.

#### Option B — Client-mediated merge with a callable validation endpoint

The client submits the guest snapshot to a callable function; the function validates shape/quantity and merges into `request.auth.uid`. This is simpler but does not prove ownership of the source UID, and the payload is client-supplied. It should be accepted only with explicit owner approval and server-side validation of product identity/prices.

#### Option C — Client-only transaction (not recommended)

After existing-account login, Firestore Rules deny the customer access to `carts/{anonymousUid}`, so the client cannot reliably read the source. Weakening rules to allow cross-UID reads would violate the isolation requirement. A client-only transaction cannot satisfy both requirements.

#### Recommended merge policy (not approved)

For duplicate `productId`:

- Sum guest and customer quantities.
- Cap at the approved per-line maximum (D14).
- Keep the destination/customer price snapshot for an existing line; use the guest snapshot only when the customer has no line for that product.
- Never silently discount, reprice, or drop a line.
- Record any cap or price conflict in `cartMigrations` and surface a summary to the user.
- Treat a missing/unavailable product according to D6: retain the snapshot, mark it unavailable, and do not silently delete it.

This policy is a recommendation only; D11/D14 must approve it.

### 4.6 Migration cleanup and recovery

Rules for cleanup:

- Never clear the handoff or delete the guest cart on authentication success.
- Never delete the guest cart immediately after the destination transaction commits.
- Mark `merged`, read back the destination, compare expected item IDs/quantities, then mark `verified`.
- Clear the local handoff only with the verified-migration guard, after verification.
- Make completion idempotent: a retry returns the existing successful state.
- Preserve a failed/interrupted migration record so it can be retried after reload or network restoration.
- Define retention for verified migration records and stale intents; do not keep indefinite PII/cart data without an owner policy.
- If the capability is lost but the source cart still exists, do not delete it. Provide an explicit support/admin recovery path rather than silent loss.

### 4.7 Security rules assessment

The owner-approved CP3 candidate is a valid starting point:

```text
match /carts/{cartId} {
  allow read, write: if request.auth != null && request.auth.uid == cartId;
}
```

That candidate is **not sufficient by itself** for CP5 because it:

- Does not validate cart shape, item fields, quantity, or timestamps.
- Does not protect against client deletion of the cart on logout.
- Does not distinguish client writes from trusted migration writes.
- Does not protect a nested array's individual entries.

**Recommended illustrative rule shape (not deployable until D1/D4/D14 are approved):**

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() {
      return request.auth != null;
    }

    function owns(uid) {
      return signedIn() && request.auth.uid == uid;
    }

    function validItem(item, productId) {
      return item.keys().hasOnly([
          'productId', 'name', 'imageUrl', 'unitPrice',
          'quantity', 'addedAt', 'priceCapturedAt', 'updatedAt'
        ])
        && item.productId == productId
        && item.productId is string
        && item.productId.size() > 0
        && item.productId.size() <= 200
        && item.name is string
        && item.name.size() > 0
        && item.name.size() <= 200
        && (item.imageUrl == null
            || (item.imageUrl is string && item.imageUrl.size() <= 2048))
        && item.quantity is int
        && item.quantity >= 1
        && item.quantity <= 99; // pending D14
        // unitPrice validation is pending D1/D4.
    }

    match /carts/{uid} {
      allow get: if owns(uid);
      allow list: if false; // no collection enumeration
      allow create: if owns(uid)
        && request.resource.data.schemaVersion == 1
        && request.resource.data.createdAt == request.time
        && request.resource.data.updatedAt == request.time;
      allow update: if owns(uid)
        && request.resource.data.schemaVersion == 1
        && request.resource.data.createdAt == resource.data.createdAt
        && request.resource.data.updatedAt == request.time;
      allow delete: if false; // logout must preserve the customer cart

      match /items/{productId} {
        allow get, list: if owns(uid);
        allow create, update: if owns(uid)
          && validItem(request.resource.data, productId)
          && request.resource.data.updatedAt == request.time;
        allow delete: if owns(uid);
      }
    }
  }
}
```

The final rules must be written and tested after the decisions in Section 8. The example intentionally leaves `unitPrice` validation unresolved.

### 4.8 Offline and interruption behavior

**Recommended default, not approved:** implement an online-first Firestore cart with a durable, UID-scoped local cache and local migration intent. Do not enable Firestore offline persistence in the first slice. Firestore's offline cache introduces conflict and merge semantics that are broader than this checkpoint's scope; enable it only after the merge/recovery model has been tested.

If offline support is desired, the local cache must:

- Be keyed by UID or an explicit guest-pending key.
- Never expose a previous customer's data to a different UID.
- Queue writes with idempotency/revision information.
- Reconcile with the server on reconnect, with a defined conflict policy.
- Never mark a migration verified solely from an unconfirmed local write.

---

## 5. Decisions that block CP5

The D1–D16 register is a domain decision register. It is distinct from the CP3 remediation decisions D1–D4 (shared-browser limitation, handoff binding timing, recovery trigger, and cleanup guardrails), which were separately owner-approved. The CP3 final-signoff phrase “owner approved D1–D4” therefore does **not** mean domain D1–D4 are resolved.

### 5.1 Domain decisions

| ID | Question | Why it matters for CP5 | Recommended default (not approved) | Security / data-integrity implication | Can CP5 proceed without it? |
|---|---|---|---|---|---|
| **D1** | Which store currency or currencies are supported? | The cart snapshot, totals, rules, and migration must have one unambiguous price type. Current source mixes `Rs`, `$`, and `Rs$`. | Use one store currency for the initial release, with an explicit `currency` field. Based on catalog-card usage, PKR is the likely default; owner must choose. If multi-currency is required, store currency per item. | Mixed currencies can produce incorrect totals, invalid comparisons, and migration ambiguity. Rules cannot validate a price without a fixed currency shape. | **No, not for a final schema.** A provider skeleton can be written, but no cart write/migration schema should be finalized. |
| **D4** | What money representation and rounding policy are used? | Firestore needs a stable numeric representation; strings and floats cannot be safely validated or summed. | Integer minor units plus currency exponent; format for display only; no intermediate rounding. | Floats can drift; string parsing can misinterpret grouping; wrong minor-unit assumptions corrupt totals. | **No, not for a final schema.** |
| **D5** | What is the stable parts product identity and catalog source? | Cart lines, duplicate detection, merge keys, URL behavior, and migration all depend on canonical product IDs. Current IDs are positional. | Introduce stable, opaque product IDs backed by a stored catalog or a stable content-derived scheme. Do not use array position. | Positional IDs can silently point to a different product after reordering; merge can duplicate or lose lines. Existing carts cannot be migrated safely without a mapping. | **No.** This is a hard blocker for Firestore cart lines and merge. |
| **D11** | Is the cart device-scoped or user-scoped, and how does guest merge work? | Determines document model, ownership, logout/reload behavior, conflict policy, and whether a Cloud Function is required. | UID-scoped `carts/{uid}` (with per-item docs), guest UID cart, automatic merge into the customer cart after sign-in, source retained until verified. | Wrong scope can leak carts across users. Client-only cross-UID merge conflicts with least-privilege rules. | **No.** This is the primary CP5 blocker. |
| **D14** | What are the maximum quantity and stock-enforcement rules? | Firestore rules, merge caps, duplicate handling, and malformed-data tests depend on it. | Positive integer, 1–99 per line; merge sums and caps at 99 with an explicit notice; no stock enforcement until a trusted inventory source exists. | Unbounded quantities permit abuse and inconsistent totals; stock claims without a source are untrustworthy. | **No for write rules/merge.** |
| **D6** | What happens when a product is missing or unavailable? | A cart can outlive a catalog change; merge and load behavior must not silently drop lines. | Retain the snapshot, mark the line unavailable, exclude it from purchasable totals, and do not delete it automatically. | Silent deletion loses user intent; showing stale prices can mislead. | **Partially.** CP5.1 can preserve snapshots, but final load/merge behavior needs D6. |
| **D13** | What timestamp storage/display model is used? | Migration records, audit fields, and recovery ordering need an unambiguous time representation. | Firestore server timestamps for server-owned audit fields; ISO 8601 UTC at the domain/UI boundary if the owner prefers a portable representation. | Client clocks can be skewed; display strings cannot be sorted or compared. | **Not a hard blocker** if the provider uses opaque version/revision fields and server timestamps internally; final domain representation should still be decided. |
| **D8** | Authentication model and user identity | Already owner-approved: Firebase Anonymous Auth, email/password, UID identity, lazy guest creation, local persistence. | Preserve the approved model. | Not a CP5 blocker. | **No decision needed.** |
| **D2** | Tax, shipping, and total policy | Affects displayed totals and checkout, not cart persistence or ownership. | Defer; do not bake tax/shipping into stored cart data. | Storing derived totals would duplicate and conflict with policy. | **Yes for cart persistence.** |
| **D3** | Cart count semantics | UI label/badge behavior, not storage ownership. | Defer; continue computing from lines/quantities. | None for persistence. | **Yes.** |
| **D7** | Review model | Unrelated to cart persistence. | Defer. | None. | **Yes.** |
| **D9** | Car listing semantics | Unrelated to parts cart persistence. | Defer. | None. | **Yes.** |
| **D10** | Trade-in persistence/PII | Unrelated to cart persistence. | Defer. | None. | **Yes.** |
| **D12** | Order/checkout contract | Cart must not be treated as an order; checkout remains disabled. | Defer. | Do not add order fields to the cart. | **Yes.** |
| **D15** | Search scope | Unrelated. | Defer. | None. | **Yes.** |
| **D16** | Whether `icon` belongs in data | Firestore cannot store a React component; the current JSON path already drops it. | Treat `icon` as presentation-only and never persist it. | A React component is not serializable and could not cross a Firestore/JSON boundary. | **No decision needed to strip it**; the domain can decide later whether an icon name is stored. |

### 5.2 CP5-specific decisions not in D1–D16

These are implementation/architecture decisions that still require owner approval and must not be silently inferred.

| ID | Question | Recommended default (not approved) | Why it matters | Can implementation proceed without it? |
|---|---|---|---|---|
| **CP5-M1** | Should guest-to-customer merge use a trusted Cloud Function + transaction, or a client-mediated approach? | Trusted callable Cloud Function + Firestore transaction. | Cross-UID login cannot read the anonymous cart under owner-only rules; client-only merge would require weakening isolation or trusting client data. | **No for the cross-UID migration checkpoint.** Provider/rules can be built before it. |
| **CP5-M2** | How is a guest cart claimed after existing-account login? | Server-issued one-time migration intent/capability created while anonymous; target UID derived from the authenticated caller; source retained until verified. | Prevents another user from claiming a guest cart by guessing a UID; provides idempotent recovery after interruption. | **No for migration.** |
| **CP5-M3** | Is offline Firestore persistence enabled in CP5? | Online-first with a UID-scoped local cache and durable local migration intent; defer Firestore offline cache. | Offline cache adds multi-tab/conflict/merge semantics not yet decided. | **Yes for provider/sync scaffolding**, but not for final persistence behavior. |
| **CP5-M4** | How should existing browser-global `localStorage['cart']` data be adopted? | Treat it as unowned legacy data; require an explicit claim/adoption action or an explicit guest assignment. Do not auto-assign it to the first customer who signs in. | The key is shared by the browser profile; automatic adoption can expose one person’s cart to another. | **No for production rollout**; it must be handled before legacy carts are migrated. |
| **CP5-M5** | Is merge automatic or user-prompted? | Automatic on sign-in, with a non-blocking summary and explicit conflict/cap notices. | The owner-approved D8 behavior says guest carts merge after sign-in; a prompt policy would need explicit approval. | **Can build the merge engine**, but UX/release behavior needs approval. |

### 5.3 Minimum approval set before implementation

At minimum, before CP5.1 can finalize a Firestore schema:

1. **D1** — currency.
2. **D4** — money representation/rounding.
3. **D5** — stable product identity.
4. **D11** — cart scope and merge policy.
5. **D14** — quantity maximum/stock behavior.

Before CP5.4 migration:

6. **CP5-M1** — trusted merge authority.
7. **CP5-M2** — guest-claim capability model.
8. **CP5-M5** — automatic vs prompted merge.

Before production rollout:

9. **CP5-M3** — offline policy.
10. **CP5-M4** — legacy local-cart adoption.
11. **D6** and **D13** — unavailable-product and timestamp behavior.

D2, D3, D7, D9, D10, D12, D15, and D16 do not block CP5, provided the cart schema does not absorb tax/order/review/search concerns.

---

## 6. Security and testing strategy

### 6.1 Threat model

| Threat | Required control | Verification |
|---|---|---|
| Guest A reads/writes Guest B's cart | Rules require `request.auth.uid == uid`; no client owner field | Rules tests with two anonymous contexts |
| Customer A reads/writes Customer B's cart | Same ownership rule; no collection enumeration | Rules tests; deny `list`; direct `get` only own doc |
| Unauthenticated read/write | `request.auth != null` on every cart path | Rules tests with unauthenticated context |
| Client spoofs owner or role | Owner from Auth UID; no `role`/`ownerUid` client write; admin only via claims | Rules tests for forbidden fields |
| Client deletes cart on logout | `allow delete: if false` for cart and items; delete only via explicit line removal | Rules tests |
| Malformed cart data | Per-item validation of product ID, name, quantity, image, money shape; size limits | Rules tests and provider tests |
| Duplicate product lines | Product ID is the item document ID | Provider and emulator tests |
| Client writes arbitrary timestamps | Server timestamps required; `createdAt` immutable | Rules tests |
| Cross-UID merge hijack | Server-issued, one-time capability; target from caller; source retained until verified | Function integration tests |
| Interrupted merge loses items | Transaction + migration state + read-back verification + idempotent retry | Emulator integration tests |
| Legacy local-cart leak | UID-scoped cache; explicit legacy adoption; logout clears visible state | Browser/integration tests |
| Shared browser profile | Accepted CP3 limitation for pre-UID handoff; document and test | Existing limitation tests plus clear user disclosure |

### 6.2 Security rules strategy

- Default deny at the database level.
- Cart documents are readable/writable only by their UID owner.
- No public reads of carts.
- No client deletion of the cart metadata document.
- Per-item validation at the item document path.
- No client writes to ownership, role, createdAt, or migration state.
- Cloud Functions use Admin SDK and bypass rules only inside an authenticated, capability-verified callable.
- App Check should be enforced before enabling production cart writes, per the prior Firebase readiness plan.
- Do not log cart contents, tokens, or email addresses.

### 6.3 Emulator and tooling readiness

| Item | Current state | Required action |
|---|---|---|
| Firebase CLI | Not installed | Install/approve Firebase CLI before emulator work |
| `firebase-tools` local dependency | Not present | Add/approve if the project uses local emulator scripts |
| Firestore emulator | Not configured | Add emulator configuration in the implementation checkpoint |
| `@firebase/rules-unit-testing` | Not present | Add/approve for rules tests |
| Java runtime | Present | Emulator prerequisite satisfied locally |
| Firestore SDK | Present under `node_modules` via `firebase` | Use through the provider; do not import in UI |
| Current tests | Vitest with mocked Firebase Auth/App | Add Firestore mock/contract tests and emulator tests |
| CI emulator execution | Not present | Add a CI job before rules/migration release |

No dependency was installed or configuration changed in CP5.0.

### 6.4 Test matrix

#### Unit/provider tests

- Load an empty cart → `items: []`.
- Load a valid cart with multiple lines and verify stable ordering/ID mapping.
- Save/update/remove/clear with revisions.
- Reject malformed item shapes, missing product IDs, invalid quantities, and non-serializable values.
- Verify `icon` is never persisted.
- Verify optimistic state updates are rolled back or marked failed when the provider rejects a write.
- Verify a UID change does not expose the previous UID's cached cart.
- Verify logout clears visible state but does not call cart deletion.

#### Rules tests (emulator)

- Anonymous A can read/write only `carts/{A}`.
- Anonymous A cannot read/write `carts/{B}`.
- Customer A can read/write only `carts/{A}`.
- Customer A cannot read/write `carts/{B}`.
- Unauthenticated read/write denied.
- Collection `list` denied.
- Owner field/metric spoof denied.
- `createdAt` mutation denied; `updatedAt` must be server time.
- Cart document delete denied.
- Valid item create/update allowed for owner.
- Invalid quantity (0, negative, fractional, > max) denied.
- Missing/extra fields denied.
- Oversized name/image/ID denied.
- Invalid money shape denied after D1/D4.
- Duplicate product ID cannot exist because item doc ID is the product ID.
- Client cannot write migration state or admin fields.

#### Cart synchronization tests

- Hydration waits for auth restoration.
- Anonymous UID cart loads after first add.
- Customer UID cart loads on sign-in.
- Cart persists after logout and reload for the same customer.
- A different customer on the same browser never sees the previous customer's cart.
- Two tabs receive updates via snapshot listener.
- Concurrent updates use revision/transaction and do not silently overwrite.
- Network failure leaves the local pending state and retry is possible.
- Sign-out during an in-flight write does not apply the write to the next user's cart.

#### Migration tests

- Disjoint guest/customer carts → union.
- Duplicate product → approved quantity/price policy.
- Quantity sum above max → explicit cap/notice, not silent loss.
- Guest-only item copied with snapshot.
- Customer-only item preserved.
- Empty guest, empty customer, both empty.
- Price conflict → destination price retained and conflict recorded.
- Missing product/unavailable → snapshot retained and marked unavailable.
- Interrupted after destination transaction but before verification → retry is idempotent.
- Interrupted before destination write → source and handoff intact.
- Capability mismatch/expiry/replay → denied; source untouched.
- Source not deleted until read-back verification.
- Handoff cleared only with the verified guard.
- Reload after interruption can resume or safely remain pending.

#### Security/abuse tests

- Attempt to write another UID's cart with a forged `ownerUid` → denied.
- Attempt to write `role`, `isAdmin`, or migration fields → denied.
- Attempt to delete source cart during migration → denied for client.
- Attempt to enumerate `/carts` → denied.
- Attempt to inject a React component/function into a cart item → rejected before Firestore serialization.
- Attempt to write a price not matching the approved shape → denied.

### 6.5 Test levels and release gates

| Level | Tooling | Gate |
|---|---|---|
| Pure unit | Vitest | Provider/schema/migration logic covered; no Firebase network |
| Rules unit | `@firebase/rules-unit-testing` + Firestore emulator | All allow/deny cases pass |
| Emulator integration | Firestore emulator + app provider | Load/save/subscribe/transaction/merge pass |
| Browser integration | Vite + emulator | Logout/reload/isolation/recovery verified |
| Real-project runtime | Owner-approved test accounts only, with cleanup | Required before release; not part of CP5.0 |

No real Firestore write or test account is authorized by this report.

---

## 7. Proposed implementation checkpoints

Each checkpoint should be independently reviewable and must stop for owner approval before the next checkpoint.

### CP5.1 — Firestore cart contract and provider

**Scope**

- Freeze the approved cart schema after D1/D4/D5/D14.
- Add a Firestore cart provider and repository behind `compose.js`.
- Preserve the local provider as a test/fallback adapter.
- Add unit tests with mocked Firestore.
- Add a UID-scoped local cache design; do not yet switch production UI.

**Dependencies**

- D1, D4, D5, D14.
- D11 for document scope (at least the user-scoped decision).

**Exit gate**

- Provider contract tests pass.
- No UI imports Firestore.
- No behavior change until CP5.3.
- No deployment.

### CP5.2 — Security Rules and indexes

**Scope**

- Add `firebase.json`, `firestore.rules`, `firestore.indexes.json`, and emulator configuration.
- Implement default-deny rules and per-item validation.
- Add rules tests.
- Add the emulator test command.
- Do not deploy rules to production.

**Dependencies**

- CP5.1 schema.
- D1/D4/D5/D14 final validation shape.
- Emulator/rules-testing tooling approved and installed.

**Exit gate**

- All ownership, malformed-data, deletion, and spoofing tests pass in the emulator.
- No production deployment.
- Rules review by the owner.

### CP5.3 — Cart hydration and synchronization

**Scope**

- Change `CartContext`/repository to async hydration.
- Wait for Firebase Auth restoration.
- Add subscribe/transaction/revision behavior.
- Add optimistic UI and retryable sync state.
- Scope local caches by UID.
- Fix the logout/reload cross-user exposure.
- Preserve existing cart UI contracts.

**Dependencies**

- CP5.1 and CP5.2.
- CP5-M3 offline/cache policy.
- D11 logout behavior.

**Exit gate**

- Same-customer persistence across logout/reload.
- Different-customer isolation.
- No stale cart flash after auth changes.
- Full regression suite passes.

### CP5.4 — Guest-to-customer migration

**Scope**

- Implement the approved merge authority (recommended: callable Cloud Function).
- Create migration intent/capability while anonymous.
- Merge into the authenticated customer cart transactionally.
- Implement duplicate/conflict/cap policy.
- Preserve source and local handoff until verified.
- Add idempotency and interruption tests.

**Dependencies**

- CP5.1–CP5.3.
- D11 and CP5-M1/CP5-M2/CP5-M5.
- D14 merge cap.
- Cloud Functions infrastructure and billing/plan approval if selected.

**Exit gate**

- Merge is atomic at the destination.
- Retry is idempotent.
- No source deletion before verification.
- No silent item loss.
- Owner reviews conflict policy evidence.

### CP5.5 — Migration cleanup, recovery, and legacy adoption

**Scope**

- Mark migration verified only after read-back.
- Integrate the verified guard with `clearGuestHandoff()`.
- Add stale/failed migration recovery.
- Handle existing browser-global `cart` data via the approved CP5-M4 policy.
- Add retention/cleanup rules for migration records.
- Add recovery UX copy/status without exposing another user's cart.

**Dependencies**

- CP5.4.
- CP5-M4.
- D13/retention decision as applicable.

**Exit gate**

- No premature handoff clearing.
- No source deletion on auth success alone.
- Legacy data cannot leak to a different UID.
- Recovery after reload/network failure is demonstrated.

### CP5.6 — Regression and runtime verification

**Scope**

- Run full Vitest suite, build, and lint.
- Run rules/emulator integration tests.
- Perform owner-approved runtime verification against the emulator and, separately, the real project if authorized.
- Verify logout/reload, cross-user isolation, merge, and interrupted recovery end to end.
- Produce a release evidence report.

**Dependencies**

- CP5.1–CP5.5.
- App Check/API-key restrictions and deployment approval.
- Test-account and cleanup authorization.

**Exit gate**

- All tests, build, lint, rules, and runtime checks pass or have owner-accepted limitations.
- No production data migration without a backup/rollback plan.
- Separate explicit release approval.

### 7.1 Dependency and release-gate summary

```text
D1 + D4 + D5 + D11 + D14
        │
        ▼
CP5.1 provider/schema ──► CP5.2 rules/indexes ──► CP5.3 sync/hydration
                                                   │
                                                   ▼
                              CP5-M1/M2/M5 ──► CP5.4 migration
                                                   │
                                                   ▼
                              CP5-M4 + retention ──► CP5.5 cleanup/recovery
                                                   │
                                                   ▼
                              App Check + test accounts ──► CP5.6 runtime
                                                   │
                                                   ▼
                                          Separate release approval
```

Release must remain blocked until CP5.6 and the owner’s explicit release approval. Passing a checkpoint is not release authorization.

---

## 8. Risks and remaining prerequisites

### 8.1 Risk register

| ID | Risk | Severity | Mitigation |
|---|---|---|---|
| R1 | Browser-global `localStorage['cart']` leaks a prior customer's cart after reload | **High** | UID-scoped cache; clear visible and scoped cache on logout; never load legacy key for a different UID; explicit legacy adoption. |
| R2 | Cross-UID guest handoff is stranded after existing-account login | **High** | Server-mediated migration intent/capability; preserve source until verified; never rely on the customer reading the anonymous cart directly. |
| R3 | Positional product IDs change meaning or duplicate after catalog changes | **High** | D5 stable IDs; no merge or migration without a product-ID mapping. |
| R4 | Mixed currency/price strings corrupt totals or merge | **High** | D1/D4 approved money type; reject unknown prices; preserve display snapshots but compute from typed values. |
| R5 | Async provider breaks existing synchronous assumptions | Medium | Explicit hydration state; optimistic writes; adapt tests; no UI direct provider access. |
| R6 | Rules cannot deeply validate a single-document array | Medium | Prefer per-item documents; otherwise accept documented rule limitation and add server validation. |
| R7 | Offline/multi-tab conflicts overwrite cart writes | Medium | Revision/transaction model; listener reconciliation; defer offline cache or define conflict policy. |
| R8 | Emulator/rules tooling is absent | Medium | Add tooling in CP5.2; run rules tests in CI; do not deploy untested rules. |
| R9 | Migration capability/token misuse | **High** | One-time server-issued capability, hashed at rest, target from auth context, expiry, replay denial, audit record. |
| R10 | Legacy local cart adoption assigns data to the wrong person | **High** | Treat legacy `cart` as unowned; require explicit claim; never auto-assign on first sign-in. |
| R11 | App Check/API-key restrictions missing before production writes | Medium | Enforce before release; keep local/emulator work separate. |
| R12 | Firestore read/write cost grows with per-item documents/listeners | Low–Medium | Cap lines (D14), favor snapshots over polling, monitor usage. |
| R13 | Cloud Functions require project/billing/deployment approval | Medium | Owner decides before CP5.4; keep client-only path unavailable rather than weakening rules. |
| R14 | Migration/audit records retain cart or identity data indefinitely | Medium | Define retention, TTL/cleanup, and privacy policy before production. |
| R15 | No rollback/backup plan for production rules/data | **High** | Version rules, stage through emulator, back up before migration, owner-approved rollback. |
| R16 | Shared-browser limitation for pre-UID handoff remains | Accepted (CP3) | Document it; do not claim stronger isolation than localStorage provides. |
| R17 | No real catalog/stock source for price/availability validation | Medium | D5/D6 and server-side validation; do not trust client prices for checkout. |

### 8.2 Prerequisites

Before CP5.1 implementation:

- Owner approval of D1, D4, D5, D11, and D14.
- Confirmation that the Firebase project has Firestore enabled (not verified in CP5.0; no Console access was used).
- Approval to add Firestore code and tests.
- Approval of the async cart contract and local-cache scoping.

Before CP5.2:

- Approval to add Firebase CLI/emulator/rules-testing tooling.
- `firebase.json`, rules, indexes, and emulator configuration design.
- Review of the rule-validation limits and the per-item document decision.

Before CP5.4:

- Owner decision on Cloud Function vs client-mediated migration.
- Cloud Functions runtime/billing/deployment approval if selected.
- Migration capability model and retention policy.
- D14 merge-cap behavior.

Before CP5.6/runtime:

- App Check and API-key restriction status confirmed.
- Owner-approved test accounts and cleanup procedure if the real project is used.
- Backup/rollback plan for rules and migration data.
- Separate release approval.

### 8.3 Explicitly not required for CP5

- Checkout/order creation (D12).
- Tax/shipping policy (D2).
- Review model (D7).
- Car listing/trade-in changes (D9/D10).
- Search changes (D15).
- Firebase Storage or image uploads.

---

## 9. Files inspected

Primary source:

- `src/context/CartContext.jsx`
- `src/context/CartContext.test.jsx`
- `src/context/AuthContext.jsx`
- `src/context/AuthContext.test.jsx`
- `src/data/cartStorage.js`
- `src/data/cartStorage.test.js`
- `src/data/compose.js`
- `src/data/compose.test.js`
- `src/data/providers/cart/localStorageProvider.js`
- `src/data/providers/auth/firebaseAuthProvider.js`
- `src/firebase/config.js`
- `src/components/GuestCartRecovery.jsx`
- `src/components/CartDrawer.jsx`
- `src/pages/CartPage.jsx`
- `src/pages/ProductPage.jsx`
- `src/data/providers/catalog/staticProvider.js`
- `src/App.jsx`
- `package.json`

Architecture/decision documents:

- `docs/architecture/DOMAIN-MODELS-AND-CONTRACTS.md`
- `docs/architecture/PHASE2-FIREBASE-READINESS.md`
- `docs/architecture/PHASE2-CP2-ADAPTER-ARCHITECTURE.md`
- `docs/architecture/PHASE2-CP3-ARCHITECTURE-READINESS-REPORT.md`
- `docs/architecture/PHASE2-CP3-AUTH-IMPLEMENTATION-PLAN.md`
- `docs/architecture/PHASE2-CP3-GUEST-CART-SECURITY-REMEDIATION-DESIGN.md`
- `docs/architecture/PHASE2-CP3-SECURITY-REMEDIATION-REPORT.md`
- `docs/architecture/PHASE2-CP3-FINAL-SIGNOFF-AUDIT.md`
- `docs/architecture/PHASE2-CP4-FIREBASE-READINESS-REPORT.md`
- `docs/architecture/PHASE2-CP4-RUNTIME-VERIFICATION-REPORT.md`
- `docs/architecture/PHASE2-CP4.1-AUTH-UX-REPORT.md`

No other file was modified by this checkpoint.

---

## 10. Final verdict and stop point

**READY WITH OWNER DECISIONS**

The target architecture is viable, and the existing provider boundary is the correct place to introduce Firestore. The implementation should **not** begin yet because:

- The owner must decide D1, D4, D5, D11, and D14 before a final schema and rules can be written.
- Cross-UID migration requires an explicit trusted-merge decision (CP5-M1/M2).
- The current browser-global cart key must be replaced with UID-scoped persistence to prevent cross-user leakage.
- The guest handoff, while secure for identity isolation, is not yet a migration mechanism for existing-account login.
- No Firestore rules, emulator, or rules-testing capability currently exists.

No implementation was started. No Firestore write, test account, Console change, rules deployment, source/configuration change, dependency installation, commit, push, merge, or deployment was performed.

**Stop here for owner review. Do not proceed to CP5.1 or any Firebase cart implementation.**
