# PHASE2 — CP5.4 Trusted Guest-to-Customer Cart Migration Report

**Status: IMPLEMENTED — STOPPED FOR OWNER REVIEW. No deployment, no commits, no pushes.**

Date: 2026-11-12
Branch: `phase1/foundation` (HEAD `ea2f4b0`) — all work uncommitted in working tree
Scope: trusted server-side guest→customer cart migration authority (Cloud Functions + Admin SDK), one-time claim capability, merge/conflict reporting, explicit customer confirmation, emulator-backed tests.

---

## 1. What was built

### 1.1 Migration authority — `functions/` (new, Admin SDK only)

| File | Role |
|---|---|
| `functions/package.json` | Node 22, `firebase-admin ^12.7.0`, `firebase-functions ^6.1.0`, main `src/index.js` |
| `functions/src/index.js` | Three v2 `onCall` callables: `createGuestCartClaim`, `getGuestCartMigrationPreview`, `confirmGuestCartMigration` |
| `functions/src/mergeCart.js` | Server-side merge: catalog lines merge by stable product ID, 99-per-line cap with preserved overflow, quantity conflicts reported, legacy entries preserved verbatim, `toMetaDoc` mirrors the provider's metadata schema |

**Security model (enforced server-side):**

- The client never supplies ownership, source UID, or cart items. Cart contents are always read server-side via the Admin SDK from `carts/{uid}/items` (CP5.2B schema).
- Claims are created **only** by an authenticated **anonymous** session (`sign_in_provider === 'anonymous'`) and require a **non-empty persisted guest cart** read server-side.
- Capability token = `claimId.secret` (`claimId` 16 bytes, `secret` 32 bytes, both base64url). The secret is stored **only** as a SHA-256 hash; the raw secret is returned exactly once and never persisted, logged, or written to audit records.
- Claims are short-lived (15 min, CP5-M2), single-use (transactional flip), and **at most one live (pending, unexpired) claim exists per anonymous identity** (duplicate `createGuestCartClaim` → `claim-already-pending`). The raw secret of an existing claim can never be re-issued because only its hash is stored.
- **Explicit confirmation:** `getGuestCartMigrationPreview` (customer-only) computes the merge, returns a display-safe summary (`itemSummaries`, `summary`, `conflicts`) and issues a one-time `confirmationId` bound to `(claimId, customerUid)` in a 10-minute `guestCartMigrationSessions` document. `confirmGuestCartMigration` requires that exact session — **no merge ever happens merely because authentication succeeded.**
- **Transactional migration:** one Admin SDK transaction writes the merged customer cart + metadata, flips the claim to `claimed`, deletes the guest cart (items + meta), and writes the audit document `guestCartMigrations/{migrationId}`. The claim document is the transactional serialization point (`tx.get` on every attempt), so concurrent/duplicate confirms serialize; guest cleanup is in the same transaction as the verified customer write, so **verification-before-cleanup is structural**.
- **Idempotent retries:** a repeated confirm by the *same* customer UID returns the stored result (`idempotent: true`, same `migrationId`); a *different* UID is refused (`permission-denied / claim-already-used`).
- **Audit hygiene:** `guestCartMigrations/{migrationId}` records claim ID, anon UID, customer UID, summary, conflicts, `authority: 'cloud-function'` — never the token or the secret hash.
- A mid-transaction failure aborts the whole transaction atomically (verified in tests): carts untouched, claim still `pending`, no audit doc, confirmation session not consumed → retryable.

### 1.2 Client data contract — `src/data/guestCartClaim.js` (new)

- Stores the claim token under `cart:guest-claim` (schema `dealsonwheels.guest-cart-claim`, v1) with created/expiry timestamps; mirrors the CP3 handoff adapter's "never truncate on failed write" behavior.
- Functions: `requestGuestCartClaim` (anonymous-only caller check), `fetchGuestCartMigrationPreview`, `confirmGuestCartMigration` (requires explicit `confirmationId`; clears the local token **only** on verified success), plus inspect/clear helpers and `maybeCreateGuestCartClaim` (fire-and-forget, never throws, throttled while an unexpired local claim exists).
- Loads `firebase/functions` dynamically and connects to the functions emulator via `VITE_FUNCTIONS_EMULATOR_HOST/PORT`.
- **Gated behind `isGuestCartClaimIntegrationEnabled()`** (`VITE_GUEST_CART_CLAIMS === 'true'`, or functions-emulator env present) — inert by default, so existing CP1–CP5.3 behavior and the jsdom test baseline are untouched. No Admin credentials anywhere in client code.

### 1.3 Integration — `src/context/CartContext.jsx` (one trigger)

- In `addToCart`, after `await ensureAnonymousSession();`, a fire-and-forget `maybeCreateGuestCartClaim(authProvider)` call. It cannot block the mutation queue and cannot fail the cart flow.

### 1.4 Configuration

- `firebase.json`: added `"functions": { "source": "functions" }` and `"emulators": { "functions": { "port": 5001 } }`.
- `eslint.config.js`: added `'functions'` to `globalIgnores` (lint stays at baseline).

---

## 2. Test results

### 2.1 New suite — `src/data/migration/guestCartMigration.functions.test.js` (18 tests)

Runs against the **real Functions Emulator** (actual callable code), **real Auth Emulator**, **real Firestore Emulator with the real `firestore.rules`**; auto-skips without emulators. Client-supplied ownership fields are actively attacked. Admin-side setup/verification uses `withSecurityRulesDisabled` per call.

| # | Scenario | Result |
|---|---|---|
| 1 | `createGuestCartClaim` refuses an authenticated (non-anonymous) caller | PASS |
| 2 | Refuses when no guest cart is persisted server-side | PASS |
| 3 | Duplicate claim requests for the same guest refused (`claim-already-pending`); original claim still valid | PASS |
| 4 | **Valid migration**: merged cart (catalog + legacy preserved verbatim), customer meta `identityType: 'customer'`, guest cart fully cleaned **after** verified success, claim flipped, audit doc exists with no token material, local token cleared only on success; carts untouched before confirm (no automatic merge) | PASS |
| 5 | **Expired capability**: refused (`claim-expired`), guest cart untouched, no audit | PASS |
| 6 | **Replayed capability**: same-UID retry idempotent (same `migrationId`); different-UID retry refused; further previews for consumed claim refused | PASS |
| 7 | **Wrong customer identity**: confirmation session bound to the preparing customer; another customer's confirm refused, nothing migrated | PASS |
| 8 | Confirm **without a prior preview session** refused (`migration-session-invalid`) | PASS |
| 9 | Preview as the anonymous guest refused **by the server** (`preview-requires-customer-identity`) | PASS |
| 10 | **Client-supplied ownership/item fields ignored**: forged `anonUid`/`sourceUid`/`items` payloads produce no forged cart; claim binds the real auth UID server-side; migration uses server-read state only | PASS |
| 11 | **Concurrent confirmations** (two sessions, parallel): serialize on the claim — exactly one audit record, one `migrationId`, no duplicated lines, guest cleaned once | PASS |
| 12 | **Quantity conflicts + overflow (99 cap)**: 60+60 → 99 + 21 overflow, conflict reported in preview and result, preserved in the customer cart | PASS |
| 13 | **Customer cart preservation**: customer-only items survive unchanged; `discardedGuestItemCount: 0` | PASS |
| 14 | **Legacy item preservation**: `unitPrice: null`, `priceStatus: 'unsupported-currency'`, `legacyPrice: '$1,200.50'` preserved verbatim — no currency conversion | PASS |
| 15 | **Mid-migration failure aborts atomically**: a guest item whose `productId` field contains `/` (storable as a field, invalid as a merged doc id) fails the customer-cart write inside the transaction → `internal / migration-failed`; customer cart unchanged, guest cart intact, claim still `pending`, no audit | PASS |
| 16 | **Verification before cleanup / retryability**: after repairing the data server-side, re-confirming with the SAME (unconsumed) session succeeds; guest cleaned, claim `claimed` | PASS |
| 17 | **Wrong claim secret refused** (`permission-denied / invalid-claim`); nothing migrated | PASS |
| 18 | **Malformed tokens refused** (`invalid-argument`); **unauthenticated callers refused on all three callables** | PASS (2 combined suites) |

### 2.2 Combined emulator run (the evidence command)

```
$env:JAVA_HOME = "C:\Program Files\Java\jdk-23.0.2"
npx firebase emulators:exec --only firestore,auth,functions --project demo-test `
  "npx vitest run --no-file-parallelism src/data/migration/guestCartMigration.functions.test.js `
   src/data/firestore.rules.test.js src/data/providers/cart/firestoreProvider.emulator.test.js"
```

Result: **Test Files 3 passed (3) — Tests 63 passed (63)** (18 CP5.4 migration + 30 CP5.3 rules + 15 CP5.2B provider). Script exited 0.

> Note: when the three files run **in parallel** (vitest default), the pre-existing CP5.2B concurrency test #15 ("concurrent whole-cart saves") flakes under the load of the functions suite (it passed in its original 2-file run, passed once in a parallel 3-file run, failed twice, and passes in isolation and with `--no-file-parallelism`). This is a **pre-existing CP5.2B timing test**, unrelated to CP5.4 code (the provider path is untouched); it is reported here for transparency. Owner may want to harden its retry window in a later checkpoint.

### 2.3 Full application suite (no emulators running)

- `npm test`: **Test Files 19 passed (19) — Tests 269 passed | 63 skipped (332)**
  - 269 = the unchanged CP1–CP5.3 jsdom baseline (mock cart provider via `VITE_CART_PROVIDER: 'mock'`).
  - 63 skipped = the three emulator suites (30 rules + 15 provider + 18 migration), as designed.

### 2.4 Build & lint

- `npm run build`: succeeds (✓ built; only the pre-existing >500 kB chunk-size warning).
- `npm run lint`: **35 problems (33 errors, 2 warnings)** — exactly the pre-CP5.4 baseline; `functions/` ignored via eslint config so the Admin SDK code does not affect the client lint baseline.

---

## 3. Security review

**Threats considered and their mitigations (verified by tests):**

1. **Forged ownership** — client sends `anonUid`/`sourceUid`/`items`: ignored; the claim binds the UID from the verified auth token (test #10). Cart contents always read server-side.
2. **Claim theft/replay** — token = `claimId.secret`; secret stored only as SHA-256; single-use transactional flip; 15-min expiry; replay by the same UID is idempotent (no state change), by another UID refused (tests #5, #6, #17).
3. **Cross-account claims** — preview requires a customer identity different from the claim's anon UID; the confirmation session is bound to `(claimId, customerUid, confirmationId)` and single-use (tests #7, #8, #9).
4. **Concurrent/duplicate migrations** — the claim document is the transactional serialization point; exactly one migration commits (test #11). At most one live claim per guest (test #3).
5. **Data loss on failure** — the entire migration (customer writes + claim flip + guest cleanup + audit) is one transaction; a failure leaves everything untouched and the session unconsumed (tests #15, #16). Guest cleanup can never commit without a successful verified migration.
6. **Silent data discard** — every guest line lands in the merged cart by stable product ID or is preserved as a legacy entry; `discardedGuestItemCount` is always 0 (tests #4, #12, #13, #14). Overflow beyond the 99 cap is preserved as an explicit quantity.
7. **Token leakage in audit/telemetry** — audit docs contain no token material or secret hash (test #4 verifies this). The client never logs the token.
8. **No automatic merge** — confirmation requires the customer to accept a preview summary; a session check is enforced server-side (tests #4, #8, #9).
9. **Admin SDK exposure** — `firebase-admin` exists only inside `functions/`; client bundle has no admin code (build output confirms; `npm run build` passes with no admin imports in `src/`).

**Non-secret-by-design:** the claim token is a capability held by the anonymous session that created it (in the same browser). It grants one migration of *its own cart*, expiring in 15 minutes, and cannot be reused.

---

## 4. Safety verification

- **Backup (outside the repo):** `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-backup-cp5.4-20261112\` — 117 files (`src/`, `docs/`, `firestore.rules`, `firebase.json`, `package.json`, `vitest.config.js`, `eslint.config.js`).
  - Combined SHA-256 over per-file SHA-256 digests (paths relative to backup root, sorted):
    `6d5f09f84f6d8ad658dfa2b75b0a243762a2b2b8d9d2b394a8be60ee55f6d34b`
- **No production writes:** all writes against the `demo-test` emulator project; the live project `dealsonwheels-92e55` was only touched by the already-approved CP5.3 rules deployment (no new deployment in CP5.4).
- **No deployment of functions; no commits; no pushes.** Working tree left uncommitted.
- **Unrelated changes preserved:** all pre-existing modified/untracked files from CP1–CP5.3 remain (see §6).
- `.env.local` untouched and never read/printed.

## 5. Files touched in CP5.4

**New:** `functions/package.json`, `functions/src/index.js`, `functions/src/mergeCart.js` (with `functions/package-lock.json` and `functions/node_modules` from the local `npm install`), `src/data/guestCartClaim.js`, `src/data/migration/guestCartMigration.functions.test.js`, `docs/architecture/PHASE2-CP5.4-GUEST-CART-MIGRATION-REPORT.md`.

**Modified:** `src/context/CartContext.jsx` (one fire-and-forget trigger), `firebase.json` (functions + emulator port), `eslint.config.js` (`functions` ignore). Nothing else.

## 6. Git status (summary)

- Branch `phase1/foundation`, HEAD `ea2f4b0`; **no commits made**.
- Working tree: 40 modified files (all pre-existing CP1–CP5.3 work plus the three CP5.4 modifications above), and ~26 untracked paths (prior checkpoint artifacts, plus `functions/`, `src/data/guestCartClaim.js`, `src/data/migration/`).
- `firestore-debug.log` is git-ignored.

## 7. Known limitations (for owner review)

1. **UI confirmation component pending.** The data contract (`fetchGuestCartMigrationPreview` → summary → `confirmGuestCartMigration`) is complete and tested, but no UI screen renders the summary/accept flow yet — by design this checkpoint stopped at the trusted data layer. The visible merge-summary component is the natural next checkpoint (CP5-M5 UI).
2. **Cart reads inside the migration transaction are non-transactional** (fresh per-attempt reads by design, documented in code). The claim doc serializes *migration-vs-migration* races, but a concurrent edit to either cart during the transaction could still be clobbered by the whole-cart write pattern. Same trade-off as the approved CP5.2B whole-cart save.
3. **Claim-creation race:** two simultaneous `createGuestCartClaim` calls for the same guest could theoretically both pass the live-claim check before either commit (non-transactional guard). Impact is bounded: both claims are individually single-use and short-lived.
4. **Firestore emulator does not enforce the 500-writes-per-transaction limit** (verified during testing); production enforces it. Carts above ~249 guest lines + ~249 customer lines would fail the migration in production (retryable, atomic). A chunked/batched migration path can be added if the owner expects such cart sizes (unlikely per D14).
5. **Pre-existing flake:** CP5.2B provider test #15 flakes only when emulator suites run in parallel (see §2.2); unaffected by CP5.4 code.
6. **Client trigger UX:** the claim is created automatically on the first cart mutation while anonymous (gated by env flag). Whether the "your cart follows you" prompt should be more/less aggressive is a product decision for the owner.

## 8. Owner decision points for CP5.4 sign-off

- [ ] Accept the claim TTL (15 min) and session TTL (10 min) values.
- [ ] Accept the "at most one live claim per guest" rule (duplicate requests refused).
- [ ] Accept the `guestCartMigrations` audit schema (claim ID + UIDs + summary, no tokens).
- [ ] Confirm UI confirmation component scope for the next checkpoint.
- [ ] Approve eventual functions deployment (CP5.5+) — none performed here.

**Stop:** CP5.4 complete; awaiting owner review before any further work.
