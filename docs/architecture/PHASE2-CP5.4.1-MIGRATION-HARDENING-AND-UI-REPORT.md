# CP5.4.1 — Guest→Customer Cart Migration Hardening & Customer Confirmation UI

**Checkpoint:** CP5.4.1 (continues CP5.4)
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-12
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Pre-edit verification and safety

- Confirmed the working repository clone, branch and HEAD above.
- Confirmed 67 pre-existing modified/untracked paths (CP4–CP5.4 work) before
  editing. No reset, stash, clean or unrelated file overwrite was used.
- Source-only backup created outside the repository:
  - Path: `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-backup-cp5.4.1-20261112\`
  - Files: **124** (source/docs/config; excludes `functions/node_modules`)
  - Manifest: `SHA256SUMS.txt`
  - Manifest SHA-256: `7911D7BFEEE764D99FE112E6327234D4B60AF3ACF41E5904D3F8B6EACDE4FFF7`
- `functions/node_modules` remains ignored and untracked (0 files tracked by Git).

---

## 2. Part A — trusted migration hardening

### A1 — atomic, one-live-claim guarantee

- New deterministic per-anonymous-UID lock document:
  `guestCartClaimLocks/{anonUid}` (`{ claimId, status, createdAt, expiresAt, usedAt? }`).
- `createGuestCartClaim` now creates the claim document **and** the lock inside one
  Admin SDK transaction. Simultaneous requests serialize on the lock document.
- If an unexpired `pending` lock exists, every loser receives
  `failed-precondition: claim-already-pending`.
- An expired lock is replaceable; the replaced capability is refused
  (`claim-expired`) and the lock is repointed at the new claim.
- The raw secret is returned exactly once at creation; only its SHA-256 hash is
  stored, so an existing claim secret can never be re-exposed.
- `confirmGuestCartMigration` flips the matching lock to `used` in the same
  transaction as the cart migration.

### A2 — transactional reads and serialization

- All migration reads now happen through `tx.get(...)` **before any write**:
  1. claim document,
  2. confirmation session document,
  3. claim lock document,
  4. customer cart metadata document,
  5. guest cart metadata document,
  6. customer item collection query,
  7. guest item collection query.
- Item snapshots preserve the Firestore document ID as `id`, so legacy lines are
  never duplicated or misidentified.
- The customer/guest metadata documents are the serialization points (CP5.2B
  pattern). Every whole-cart provider save writes the metadata document, so a
  concurrent save makes the migration transaction retry with fresh reads.
- The merge is recomputed from **each attempt's fresh reads** inside the retry
  callback; the preview is never reused as migration input.
- Confirmation sessions now use the deterministic document ID `confirmationId`,
  which allows the session to be read transactionally. The session is marked
  consumed best-effort after commit; expiry bounds any leftover.
- Guest cleanup, claim flip, lock update, customer cart write and audit record
  all commit atomically. Guest data is only removed when the verified customer
  write, claim state and audit commit together.

### A3 — transaction budget guard

- `MAX_TX_WRITES = 450` (conservative ceiling below Firestore's 500-write limit).
- `MAX_TX_DOC_ACCESSES = 480`, because Firestore's 500-document transaction limit
  covers **reads + writes**, not writes alone. The migration reads roughly one
  document per document written plus five fixed claim/session/metadata docs, so
  the combined budget is checked as well.
- `countMigrationWrites` = merged item sets + guest item deletes + 6.
- `countMigrationReads` = guest items + customer items + 7.
- Exceeding either budget throws
  `resource-exhausted: migration-too-large` with
  `{ writeCount, writeLimit, docAccessCount, docAccessLimit }`.
- The guard runs before any mutation, inside the transaction but before the
  first write. Oversized carts are rejected whole: nothing is truncated and
  nothing is partially migrated. No chunked migration was added.
- The preview returns `writeCount`, `writeLimit`, `readCount`,
  `docAccessCount`, `docAccessLimit` and `tooLarge`.

### Supporting server changes

- Display-safe preview projection now includes per-item `unitPrice`,
  `legacyPrice`, `priceStatus`, `priceStatusDetail`, `guestQuantity`,
  `customerQuantity`, `source` and `origin`.
- Preview conflict/overflow data continues to come from the merge authority.
- Idempotent confirm by the same customer UID still returns the stored result; a
  different UID is refused.

---

## 3. Part B — customer confirmation UI

New component: `src/components/GuestCartMigrationPrompt.jsx` (+ `.css`).

**Behaviour**

- Uses only the existing server contracts: `requestGuestCartClaim`,
  `fetchGuestCartMigrationPreview`, `confirmGuestCartMigration`. No browser-side
  merge logic; all summary/conflict/overflow data comes from the trusted server.
- Explicit review dialog shows:
  - guest / current / after-restore item counts,
  - each resulting line with name and quantity,
  - unit price for resolved PKR lines, verbatim legacy price for unresolved lines,
  - which lines come from the guest cart, the customer cart, or both,
  - quantity conflicts with guest + customer → merged quantities,
  - 99-unit-cap overflow, preserved and labelled,
  - unresolved legacy entries, labelled “kept exactly as it is”,
  - a prominent **“No merge has happened yet”** notice.
- Actions: **“Confirm and restore cart”** and **“Cancel / Not now”**.
- Confirm sends the server-issued `confirmationId`; the button is disabled while
  in flight and a `submittingRef` guard blocks duplicate requests.
- On verified success: the cart is re-hydrated from the server via the new
  `CartContext.refreshCart()`, the success message is shown, and the data layer
  clears the local claim token only after `result.ok === true`.
- On failure: the claim, preview and both carts are preserved; a mapped error is
  shown. Expired/used/invalid/superseded claims are non-retryable; an invalid
  confirmation session offers an inline “Refresh preview”; `migration-too-large`
  disables confirm and explains that nothing was truncated.
- Cancel/close/press-Escape only dismisses the prompt for this browser session
  (`sessionStorage['cart:guest-claim-prompt-dismissed']`) and never migrates,
  clears the claim or mutates either cart. No repeated forced prompt.
- Auto-open happens at most once per browser session and only when a signed-in
  customer still holds a claim. A cart-page banner
  (`GuestCartMigrationBanner`) provides a non-forcing re-entry point and shows
  only while a claim is still stored.
- No automatic migration on login. Feature-flag / emulator gating is preserved;
  when disabled the component renders nothing and guest/cart behavior is
  unchanged.
- No claim token, secret or Admin internal is logged or rendered.
- Accessibility: `role="dialog"`, `aria-modal`, labelled/described, reuse of the
  shared `useDialogA11y` focus trap, `role="alert"` errors, `role="status"`
  loading/success states, reduced-motion support.
- Responsive dark premium automotive styling, bottom-sheet layout on small
  screens; CSS entrance animation replaces the former framer-motion wrapper to
  keep the lint baseline unchanged.
- Mounted globally in `src/App.jsx`; banner mounted in `src/pages/CartPage.jsx`.
  No new routes or redesigns.

`CartContext` gained `refreshCart()`: it awaits the pending mutation queue and
re-hydrates the cart for the current identity, so the UI displays the
server-written cart instead of computing anything locally.

---

## 4. Part C — verification

### Emulator suites (real Functions + Auth + Firestore + rules)

Run together with `--no-file-parallelism`:

| Suite | Tests |
|---|---|
| `src/data/migration/guestCartMigration.functions.test.js` | 25 passed |
| `src/data/firestore.rules.test.js` | 30 passed |
| `src/data/providers/cart/firestoreProvider.emulator.test.js` | 15 passed |
| **Combined** | **70 passed / 3 files** |

Migration suite covers:

- simultaneous claim creation → exactly one live claim, three
  `claim-already-pending` refusals, one claim document and one pending lock;
- expired claim replacement + old capability refused + new capability usable;
- recomputation of the merge from fresh transaction reads (guest edit after
  preview);
- concurrent guest-cart edit serialized into the migration or failing safely;
- concurrent customer-cart edit never disappearing;
- oversized cart rejected with `migration-too-large`, nothing truncated, guest
  data intact, claim/lock still pending, no audit record;
- within-budget cart migrates completely;
- replay/wrong identity/wrong secret/atomic rollback/preservation/audit and
  “no cleanup before verified success” cases retained from CP5.4.

### Non-emulator suite (emulators stopped)

```
Test Files  20 passed (20)
Tests       282 passed | 70 skipped (352)
```

The 70 skipped tests are the emulator-gated suites, unchanged.

### Build

```
vite v7.2.4 — 2165 modules transformed — built successfully
```

Only the pre-existing chunk-size advisory (>500 kB) is emitted.

### Lint

```
✖ 35 problems (33 errors, 2 warnings)
```

Exactly the pre-existing baseline; no new lint findings from CP5.4.1.

### Client bundle inspection

Scanned all `dist/assets/*.js` for `firebase-admin`, `BEGIN PRIVATE KEY`,
`private_key`, `secretHash`, `service-account` and `guestCartClaims`:

```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

### Repository hygiene

- Branch/HEAD unchanged; no commit, push, merge or deployment.
- `functions/node_modules/` is ignored/untracked (0 tracked files).
- No production project was contacted; emulators used `--project demo-test`.
- No changes to `main` and no unrelated UI/module edits.

---

## 5. Changed files in CP5.4.1

Modified:

- `functions/src/index.js` — A1 lock transaction, A2 transactional reads,
  A3 write + document-access budgets, display-safe preview fields, deterministic
  session doc ID.
- `src/context/CartContext.jsx` — `hydrateCart` returns its promise; added and
  exported `refreshCart`.
- `src/App.jsx` — mount `GuestCartMigrationPrompt`.
- `src/pages/CartPage.jsx` — render `GuestCartMigrationBanner`.
- `src/data/migration/guestCartMigration.functions.test.js` — extended 18 → 25
  emulator tests (A1/A2/A3 + lock assertions + combined budget assertions).

Added:

- `src/components/GuestCartMigrationPrompt.jsx`
- `src/components/GuestCartMigrationPrompt.css`
- `src/components/GuestCartMigrationPrompt.test.jsx` (13 tests)
- `docs/architecture/PHASE2-CP5.4.1-MIGRATION-HARDENING-AND-UI-REPORT.md`

---

## 6. Documented limitations

1. **Whole-cart provider contract is last-writer-wins after migration.** The
   migration retries if a provider save commits first and therefore never
   blindly overwrites it. However, if a whole-cart provider save commits *after*
   the migration transaction, that later save is authoritative and may replace
   the merged cart. The customer always sees the refreshed server state; the
   server cannot distinguish that legitimate later save from an intended cart
   change without changing the provider contract (e.g. per-item writes or a cart
   version precondition). This is the precise A2 limitation; no silent
   overwrite occurs in the other ordering.
2. **Post-sign-in claim renewal is not possible.** Claims are created only by the
   live anonymous session. If a claim expires or is used after the customer has
   signed in, the original anonymous identity is no longer available to mint a
   replacement. Guest data is preserved, but recovery through this flow requires
   a new guest session/claim.
3. **Migration capacity is bounded, not chunked.** The combined read+write budget
   rejects roughly more than ~230 combined guest/customer lines. This is
   intentional (no partial migration). Removing items and retrying is the
   supported recovery path.
4. **Emulators do not enforce Firestore's 500-document transaction limit.** The
   limit is enforced by the server-side budget guard and asserted in tests
   (`writeLimit = 450`, `docAccessLimit = 480`), not by the emulator itself.
5. **UI and server were verified separately.** The component suite uses the real
   server response shape; the server suite exercises the real callables. No
   automated full-browser E2E run (Auth UI → claim → preview → confirm) was
   performed in this checkpoint.
6. **Auto-open dismissal is per browser tab session.** `sessionStorage` means a
   new tab may show the review dialog again; the banner remains the explicit
   re-entry point and nothing migrates without confirm.
7. **Unresolved legacy prices are shown verbatim and excluded from resolved
   totals**, as approved. The customer must review them; no currency conversion
   is performed.

---

## 7. Verdict

**READY WITH DOCUMENTED LIMITATIONS**

Stopped for owner review. No commit, push or deployment has been made.
