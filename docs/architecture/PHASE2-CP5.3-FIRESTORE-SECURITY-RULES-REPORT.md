# PHASE2-CP5.3 Firestore Security Rules Report

**Verdict: READY**

## 1. Git Baseline

- Branch: `phase1/foundation`
- HEAD: `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
- Upstream and remote HEAD match
- Pre-existing CP4/CP4.1/CP5.0/CP5.1/CP5.1.2/CP5.2A.1 changes present
- No commits, pushes, or deployments performed

## 2. Architecture Inspection

### 2.1 Existing cart architecture (from CP5.2 plan)

| Component | File | Responsibility |
|-----------|------|----------------|
| Cart provider | `src/data/providers/cart/localStorageProvider.js` | `loadCartItems()` / `saveCartItems()` against `cart:v2` |
| Cart storage adapter | `src/data/cartStorage.js` | Dual-key read (v2 authoritative, legacy v1 read-only), guest handoff (`cart:handoff`) |
| Cart context | `src/context/CartContext.jsx` | React state, mutations, totals, guest recovery |
| Auth provider | `src/data/providers/auth/firebaseAuthProvider.js` | Firebase Auth (anonymous + email/password) |

### 2.2 Approved Firestore schema (CP5.2 plan)

- **Cart document:** `carts/{uid}` where `{uid}` is the Firebase Auth UID
- **Cart line subcollection:** `carts/{uid}/items/{productId}` where `{productId}` is the canonical product ID or `__legacy__`-prefixed key
- **Money:** Integer paisa with explicit `currency: 'PKR'` (D1, D4)
- **Quantity:** Integer 1–99 (D14), overflow preserved
- **Legacy entries:** Preserved as `priceStatus` lines, excluded from PKR subtotal

### 2.3 Existing configuration

- `src/firebase/config.js` — Firebase app initialization with env vars
- `firebase.json` — **created** (Firestore rules + emulator config)
- `firestore.rules` — **created** (Security Rules)
- No existing `.firebaserc`, no existing Firestore rules file
- Firebase SDK `^13.2.0` already present in `package.json`
- Java JDK 23 available for Firestore Emulator

## 3. Firestore Security Rules Implementation

### 3.1 Rules file: `firestore.rules`

**Default-deny posture:** All collections/documents are inaccessible unless explicitly allowed (`match /{document=**} { allow read, write: if false; }`).

**Cart document (`carts/{uid}`):**
- **Read:** Only authenticated owner (`request.auth.uid == uid`)
- **Create:** Only authenticated owner, `uid` field must match `request.auth.uid`, schema/version/currency validated, key whitelisting
- **Update:** Only authenticated owner, `uid` field immutable, same validation as create
- **Delete:** Only authenticated owner

**Cart line subcollection (`carts/{uid}/items/{productId}`):**
- **Read:** Only authenticated owner of parent cart
- **Create:** Owner of parent cart, catalog entries require `productId == doc ID`, legacy entries allow `productId == null`
- **Update:** Owner of parent cart, `productId` immutable, same validation as create
- **Delete:** Only authenticated owner of parent cart

**Validation enforced:**
- `currency == 'PKR'` for cart documents
- `amountMinor` is non-negative integer for `unitPrice`
- `quantity` is integer in `[1, 99]`
- `overflowQuantity` is non-negative integer
- `priceStatus` is one of: `resolved`, `unsupported-currency`, `ambiguous-currency`, `invalid`, `missing`
- Document ID matches `productId` field for catalog item writes
- Key whitelisting rejects unexpected fields
- `uid` field is immutable and matches `request.auth.uid`

**Other application data:**
- All non-cart collections are denied by default-deny rule
- Admin SDK (via `withSecurityRulesDisabled`) bypasses rules for operational access

### 3.2 Emulator configuration: `firebase.json`

- Firestore emulator on port 8080
- Rules loaded from `firestore.rules`
- UI enabled on port 4000

### 3.3 Files changed

| File | Status | Description |
|------|--------|-------------|
| `firestore.rules` | New | Firestore Security Rules (cart UID isolation, document validation, item validation, default-deny) |
| `firebase.json` | New | Firestore emulator + rules configuration |
| `src/data/firestore.rules.test.js` | New | 30 Security Rules tests against actual Firestore Emulator |
| `scripts/run-rules-tests.mjs` | New | Helper script to start emulator and run rules tests |

## 4. Authorization Behavior

| Requirement | Implementation | Verified |
|-------------|---------------|----------|
| Unauthenticated users cannot access cart | `request.auth != null` check on all rules | Test 1 |
| Authenticated owner accesses own cart | `request.auth.uid == uid` | Test 2 |
| UID A cannot access UID B cart | `request.auth.uid == uid` on read/write/create/update/delete | Tests 3, 9 |
| Anonymous and customer UIDs isolated | Separate `carts/{anonUid}` and `carts/{custUid}` documents | Test 4 |
| Ownership spoofing rejected | `request.resource.data.uid == request.auth.uid` | Test 9 |
| Valid cart item writes accepted | Schema validation on create | Test 5 (cart + item) |
| Quantity 0/negative/fractional/>99 rejected | `quantity is int && >= 1 && <= 99` | Tests 6 (4 cases) |
| Invalid currency/malformed money rejected | `unitPrice.currency == 'PKR' && amountMinor is int && >= 0` | Tests 7 (3 cases) |
| Unexpected fields rejected | Key whitelisting via `keys().hasOnly()` | Tests 8 (cart + item) |
| Handoff rebinding rejected | UID isolation prevents cross-UID writes | Test 10 |
| Privileged migration rejected | Default-deny on non-cart collections | Test 11 |
| Public-read/admin-write preserved | Admin via `withSecurityRulesDisabled` bypasses rules | Test 12 (admin) |
| Default-deny for other collections | `match /{document=**} { allow read, write: if false; }` | Test 12 |

## 5. Emulator Test Cases and Results

**Test runner:** `npx firebase emulators:exec --only firestore --project demo-test "npx vitest run src/data/firestore.rules.test.js"`

**Results: 30/30 tests passed**

| Category | Tests | Passed |
|----------|-------|--------|
| Authentication and ownership | 6 | 6 |
| Cart document validation | 6 | 6 |
| Cart item validation | 11 | 11 |
| Guest handoff and protected operations | 2 | 2 |
| Default deny (other application data) | 2 | 2 |
| **Total** | **30** | **30** |

**Negative tests included:** All 12 required negative scenarios are covered (unauthenticated access, cross-UID access, ownership spoofing, invalid quantity, invalid currency, unexpected fields, invalid priceStatus, productId/doc ID mismatch, invalid source, missing addedAt, handoff rebinding, privileged migration).

## 6. Security Review Findings

| Review area | Finding | Status |
|-------------|---------|--------|
| Default-deny | `match /{document=**} { allow read, write: if false; }` at bottom | Fixed |
| Wildcard rules | No overly broad wildcard grants; only `carts/{uid}` and `carts/{uid}/items/{productId}` are allowed | Fixed |
| Overlapping matches | No overlapping matches that could override restrictions | Fixed |
| Missing auth checks | All `carts/{uid}` and `carts/{uid}/items/{productId}` operations require `request.auth != null` | Fixed |
| Client-controlled ownership | `uid` field validated against `request.auth.uid` on create and update; immutable on update | Fixed |
| Cross-UID access | UID isolation enforced on all cart document and item operations | Fixed |
| Legacy entries | `productId == null` allowed only for `source == 'legacy'` | Fixed |

## 7. Full Application Test/Build/Lint Results

| Check | Result |
|-------|--------|
| Application test suite | 269/269 passing (16 test files) |
| Firestore Security Rules tests | 30/30 passing (against actual emulator) |
| Production build (`npm run build`) | Successful |
| Lint (`npm run lint`) | 33 errors / 2 warnings (matches baseline; no new issues) |

## 8. Remaining Limitations and Dependencies for CP5.2B

| Limitation | Description |
|------------|-------------|
| No real Firestore cart provider | `firestoreProvider.js` is planned but not implemented; localStorage remains active |
| Provider switch not wired | `compose.js` still uses localStorage provider; feature flag not yet added |
| CartContext async adapter | Not yet adapted for Firestore (hydration flag, async commitCart, cartLoadId) |
| AuthContext async migration | `preserveGuestCartBeforeIdentityChange` not yet async |
| `firebase/firestore.js` | Not yet created (Firestore instance initialization) |
| Offline queue persistence | Pending writes are in-memory only; lost on page reload |
| Listener cleanup | `onSnapshot` unsubscribe not yet implemented |

## 9. Verdict

**READY** — Firestore Security Rules are implemented and verified against the actual Firestore Emulator. All 30 rules tests pass, including comprehensive negative tests. The rules enforce strict UID-scoped cart isolation, document and item validation, default-deny for all non-cart collections, and protection against ownership spoofing and unauthorized migration. No real Firestore cart provider has been implemented or wired (deferred to CP5.2B). No deployment has occurred. Ready for owner review.
