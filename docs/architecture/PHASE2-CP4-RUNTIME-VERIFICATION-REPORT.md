# Deals on Wheels — Phase 2 CP4: Runtime Verification Report

**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch:** `phase1/foundation`  
**Verified HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`  
**Date:** 2026-11-10  
**Change class:** Runtime verification plus documentation only. No application source, dependency, Firebase Console, Firestore, Storage, or deployment change was made. No commit, push, or merge was performed.

> **Secrets:** No Firebase API key, credential, ID token, or other secret is reproduced in this report. The client-side console URL that exposed the browser API key during diagnosis is deliberately omitted.

---

## 1. Final verdict

**PASS WITH LIMITATIONS**

The application ran against the genuine `dealsonwheels-92e55` Firebase project using the existing `.env.local`. Public browsing worked without authentication, opening and navigating the site created no anonymous user, adding one product created exactly one anonymous Firebase Authentication user, the guest-cart handoff was bound to that exact UID, and a reload restored the same anonymous session and cart with no second sign-up.

The disposable anonymous user was deleted using a guarded `deleteUser` call limited to the exact UID observed in this run. No Firestore or Storage traffic occurred. The complete Vitest suite, production build, and ESLint results match the CP3 baseline.

Limitations remain because email/password operations, account linking fallback, logout persistence, and password reset were verified through unit tests and controlled mocks rather than live customer accounts or real reset emails, and because deletion was confirmed client-side only. These limitations are detailed in Section 12.

---

## 2. Repository and Git baseline

| Check | Result |
|---|---|
| Repository | `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808` |
| Branch | `phase1/foundation` |
| HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Upstream | `origin/phase1/foundation` |
| Remote branch HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Local == remote | Yes |
| Working tree before this report | Two pre-existing CP4 documentation changes only |
| Application source changed | No |
| Dependencies changed | No |
| Commit / push / merge / deploy | None |

Working-tree entries observed before the report was created:

```text
 M docs/architecture/PHASE2-CP4-FIREBASE-PROJECT-SETUP.md
?? docs/architecture/PHASE2-CP4-FIREBASE-READINESS-REPORT.md
```

This report adds a third untracked documentation file. Nothing was staged, committed, pushed, or deployed.

### Relationship to the prior CP4 readiness report

`PHASE2-CP4-FIREBASE-READINESS-REPORT.md` concluded **READY WITH OWNER ACTIONS** because the local Firebase values were then placeholder-like and mutually inconsistent, which blocked real-project runtime verification.

That finding is **superseded for local runtime purposes** by this checkpoint:

- The canonical checkout now contains the genuine Firebase Web App configuration in `.env.local`.
- All project identity fields are internally consistent with `dealsonwheels-92e55`.
- A live anonymous sign-up, session restore, and guarded deletion succeeded against the real project.

The earlier report remains historically accurate for the state it examined. Its recommendation to run CP4 runtime verification after supplying genuine values has now been carried out. Production readiness and deployment remain separately blocked and were not tested.

---

## 3. Firebase project and configuration verification (redacted)

The environment was inspected with a local parser that output only presence, shape, and equality results. Values were not printed.

| Check | Result |
|---|---|
| `.env.local` present | Yes |
| Git-ignored | Yes (`.env.*`) |
| Tracked in Git | No |
| API key present | Yes |
| API key shape (expected Firebase browser-key prefix and length) | Valid |
| `VITE_FIREBASE_PROJECT_ID` equals `dealsonwheels-92e55` | Yes |
| Auth domain matches the project | Yes |
| Storage bucket matches the project | Yes |
| Messaging sender ID matches the project | Yes |
| App ID matches the project | Yes |
| Measurement ID present | Yes |
| All six identity fields consistent with one project/Web App | Yes |

No Firebase Console setting, provider setting, authorized-domain list, API restriction, Firestore rule, or Storage rule was inspected or changed. The origin behavior in Section 4 was observed from the client only.

---

## 4. Public browsing results

Testing was performed in a dedicated in-app browser tab against a fresh local origin. Before the first sign-up attempt, the origin had:

- zero `localStorage` keys,
- zero Firebase Authentication records in IndexedDB,
- no customer session, cart, or handoff.

| Page | Loaded | Anonymous user created | Sign-up request fired | Notes |
|---|---|---|---|---|
| `/` | Yes | No | 0 | Home page rendered with navigation, search, categories, and footer |
| `/category/exterior` | Yes | No | 0 | Category listing rendered |
| `/buy-sell` | Yes | No | 0 | Buy & Sell listing rendered with used-car links |
| `/cart` | Yes | No | 0 | Cart page rendered |
| product page | Yes | No | 0 | Product detail rendered with an `Add to Cart` control |

No anonymous sign-up occurred merely by opening, refreshing, or navigating between public pages. This matches the lazy-auth design: authentication starts only when the guest-cart workflow needs it.

### Origin restriction observed during setup

- `http://127.0.0.1:5175` returned a `403` from the Firebase Auth sign-up endpoint. No user was created and no session persisted.
- `http://localhost:5175` also returned a `403` for the sign-up endpoint. No user was created and no session persisted.
- `http://localhost:5173` succeeded.

This is consistent with a browser-key application/referrer restriction that does not accept the `127.0.0.1` host or the alternate local port. The exact Console restriction was not read or modified. **The successful `localhost:5173` run is the authoritative runtime evidence in this report.** The failed attempts created no users, cart data outside the isolated origin, or Firestore/Storage traffic.

---

## 5. Lazy anonymous-auth results

A single product (`wheels-product-0`, displayed as Wheels & Rims) was added from `http://localhost:5173/category/exterior/wheels/wheels-product-0`.

| Step | Auth records | Cart items | Handoff | Sign-up requests |
|---|---|---|---|---|
| Before click | 0 | 0 | None | 0 |
| Immediately after `Add to Cart` | 0 | 1 | `pending`, no UID, 1 item | 0 |
| After auth completed (~1.84 s) | 1 anonymous record | 1 | `bound`, `identityType: anonymous`, 1 item | 1 |

Key observations:

- The pending handoff was written **before** anonymous authentication began.
- Exactly **one** anonymous Firebase Authentication user was created for the entire run.
- The handoff `firebaseUid` matched the authenticated UID exactly.
- The cart still contained the same single item after binding.
- The app used the authenticated UID for handoff ownership rather than a client-generated identity.

**Disposable UID created and later deleted:** `iJ09XyXVsXfmL0J2z1xlG2SVoW43`

Firebase reported this user as `isAnonymous: true` with no email and no linked provider before deletion.

---

## 6. UID and reload persistence results

After the handoff was bound, the product page was reloaded without clearing storage.

| Check | Result |
|---|---|
| Anonymous UID after reload | `iJ09XyXVsXfmL0J2z1xlG2SVoW43` (same) |
| `isAnonymous` after reload | `true` |
| New sign-up requests on reload | 0 |
| Cart after reload | 1 item (`wheels-product-0`, quantity 1) |
| Handoff after reload | `bound`, same UID, `identityType: anonymous` |
| Auth restore latency observed | ~31 ms to a restored record |
| Navigation UI after restore | Authenticated user avatar rendered |
| Cart badge after restore | `1` |

No second anonymous user was created. The Firebase IndexedDB auth record was the authoritative source for session restoration.

### Persistence nuance

`localStorage['user']` was absent after authentication state synchronized, while the Firebase Authentication IndexedDB record restored the anonymous session correctly. This is a transitional persistence detail, not an authentication failure: the UI, cart, and handoff all restored from the Firebase session and local cart storage. The SDK's default persistence behavior is relied upon and is not explicitly configured in application code. Section 12 lists this as a limitation/owner decision.

---

## 7. Authentication behavior results

Live runtime verification covered the anonymous provider, session restoration, and `onAuthStateChanged` UI updates. Operations that would require a permanent customer account, a real reset email, or mutation of an existing customer were verified through the existing unit tests and controlled mocks.

| Behavior | Method | Result | Evidence |
|---|---|---|---|
| Anonymous provider works | Live | Pass | One anonymous UID created; `isAnonymous: true` |
| Auth state restoration | Live | Pass | Same UID restored after reload |
| `onAuthStateChanged` updates the app | Live | Pass | Navbar changed to authenticated avatar; cart badge showed `1` |
| Signup is wired to the auth provider | Unit test | Pass | `signup creates a user via Firebase auth` |
| Email/password login is wired | Unit test | Pass | `login authenticates with email/password` |
| Anonymous upgrade uses `linkWithCredential` | Unit test | Pass | `login upgrades anonymous account preserving uid via linkWithCredential` |
| Signup links an anonymous account while preserving UID ownership | Unit test | Pass | `links an anonymous account on signup and preserves UID ownership` |
| Existing-account fallback preserves the guest handoff | Unit test | Pass | `prepares and preserves the guest handoff before existing-customer login` |
| Failed login preserves the handoff | Unit test | Pass | `preserves the guest handoff when login fails` |
| Logout clears visible cart but preserves persisted cart | Unit test | Pass | `clears the visible cart on customer logout but preserves persisted cart` |
| Logout does not clear the handoff | Unit test | Pass | `does not clear the handoff on logout` |
| Logout clears the visible user | Unit test | Pass | `clears the user on logout` |
| Password reset calls Firebase with the correct email | Unit test | Pass | `calls sendPasswordResetEmail with the correct email` |
| Password reset response is non-enumerating | Unit test | Pass | `shows the same non-enumerating message on Firebase error` |
| Password reset does not create an anonymous session | Unit test | Pass | `does not create an anonymous session during password reset` |
| Password reset does not alter cart or handoff | Unit test | Pass | `does not alter the cart or guest handoff during password reset` |

No permanent customer account was created, no real password-reset email was sent, and no existing Firebase user was signed into or modified.

---

## 8. Guest-cart recovery and identity-isolation results

Recovery remained explicitly user-triggered and UID-bound throughout.

| Check | Method | Result |
|---|---|---|
| Handoff is bound to one UID | Live + unit | Pass |
| Recovery requires matching UID | Unit | Pass — `recovers a matching UID-bound handoff explicitly` |
| Mismatched UID is refused and handoff preserved | Unit | Pass — `refuses recovery for a mismatched UID and preserves the handoff` |
| Foreign UID handoff cannot be overwritten | Unit | Pass — `never overwrites a handoff bound to another Firebase UID` |
| Other identity's handoff is not claimed during login | Unit | Pass — `does not overwrite a handoff owned by another identity on login` |
| Unclaimed pending handoff is never exposed | Unit | Pass — `never exposes an unclaimed pending handoff` |
| Recovery never overwrites a non-empty cart | Unit | Pass — `never overwrites a non-empty cart` |
| Repeated recovery is idempotent | Unit | Pass — `is idempotent: a repeated recovery does not duplicate items` |
| Restored anonymous session binds a pending handoff | Unit | Pass — `binds a pending handoff when an anonymous session is restored` |
| Cart is restored from local persistence | Live + unit | Pass |
| Handoff is written before sign-in begins | Unit + live | Pass — `persists a pending handoff before signInAnonymously begins` |

The isolated test origin had no pre-existing cart or handoff, so no cross-customer data was present to recover. No attempt was made to recover a handoff belonging to a real customer.

---

## 9. Disposable test-user creation and cleanup status

| Item | Result |
|---|---|
| Anonymous users created in this run | Exactly 1 |
| UID | `iJ09XyXVsXfmL0J2z1xlG2SVoW43` |
| `isAnonymous` at deletion | `true` |
| Deletion guard | Current user UID had to equal the recorded UID and `isAnonymous` had to be `true` before `deleteUser` was called |
| Deletion API | Firebase client `deleteUser` |
| Current user after deletion | `null` |
| Firebase IndexedDB auth records after deletion | `0` |
| Test-created `cart` key removed | Yes |
| Test-created `cart:handoff` key removed | Yes |
| Remaining `localStorage` keys on test origin | None |
| Pre-existing customer data modified | No |
| Other Firebase users touched | No |

Cleanup was limited to the exact anonymous UID created during this run and to storage keys created by the test on the isolated origin.

**Limitation:** deletion was confirmed through the client SDK and local IndexedDB only. No Admin SDK or server-side user listing was used, so server-side absence is not independently re-confirmed in this report. See Section 12.

---

## 10. Firestore and Storage side-effect confirmation

| Check | Result |
|---|---|
| Firestore network resources observed | 0 |
| Storage network resources observed | 0 |
| Firestore SDK imports/calls in `src/` | None |
| Storage SDK imports/calls in `src/` | None |
| Firestore writes | None |
| Storage uploads | None |
| Purchases, orders, or bookings | None |
| Firebase Auth network resources observed | Auth only (`identitytoolkit` sign-up/account lookup traffic) |

Application source uses Firebase Authentication only. No customer document, collection, or storage object could have been created by this verification through the application.

---

## 11. Test, build, and lint results

| Check | Command | Result | CP3 baseline | Difference |
|---|---|---|---|---|
| Vitest | `npx vitest run` | 10 files, **152/152 passed** | 152 passing | None |
| Production build | `npm run build` | Success, **2,146 modules** transformed | Successful | None |
| ESLint | `npm run lint` | **33 errors, 2 warnings** | 33 errors, 2 warnings | None |

Non-blocking tool output observed: `baseline-browser-mapping` data age warning, `Browserslist` data-age warning, and jsdom `scrollTo()` not-implemented notices. These are pre-existing tooling notices, not application regressions.

No new lint error, test failure, or build failure was introduced by this checkpoint.

---

## 12. Evidence, remaining limitations, and owner actions

### Evidence

| Item | Path | SHA-256 |
|---|---|---|
| Pre-report source-only snapshot | `C:\Users\durra\Downloads\Compressed\DealsonWheels-phase1-backups\20261110-185204-p2cp4-runtime-pre-report\source-only.zip` | `59BF0CFF086C947327E1414F16E376F8BA9D1015CEEE18B685A03D6D4C0CE3DC` |
| Live cart screenshot | `C:\Users\durra\Downloads\Compressed\DealsonWheels-phase1-backups\20261110-185204-p2cp4-runtime-pre-report\cp4-live-cart-evidence.jpeg` | `5F1ACC49DA0150945CCB51034C3BF85C3C93121B320A3F0A113421031A2C8F71` |

The snapshot contains 205 files, is 121,118,820 bytes, and contains zero `.env*` or key/credential files. Excluded: `node_modules`, `dist`, `.git`, `.env`, `.env.local`, and key/credential patterns.

Redaction rules applied:

- No API key, credential, ID token, or auth header is included.
- The console source URL that contained the browser API key is omitted.
- The screenshot shows public product/cart UI, not credentials or tokens.
- The disposable anonymous UID is included only because the owner requested it be recorded in the local report.

### Remaining limitations

1. **Email/password, account linking, fallback, logout persistence, and password reset were not live-tested.** These were verified with the existing Vitest suite and controlled mocks because live testing would require a permanent customer account or a real reset email, both prohibited.
2. **Deletion is client-confirmed only.** There was no server-side/Admin SDK re-query to prove the user record is gone from the Firebase project. The client observed `null` current user and zero local auth records.
3. **Only `http://localhost:5173` was verified.** The browser key rejected `127.0.0.1` and the alternate local port. Production origins and the production deployed configuration were not tested.
4. **Persistence behavior is implicit.** `localStorage['user']` is absent after auth sync while Firebase IndexedDB remains authoritative. The app relies on the SDK's default `local` persistence rather than an explicit configuration.
5. **Isolation was by dedicated tab plus verified-empty origin**, not a separately created browser profile. The test origin had no pre-existing session, cart, handoff, or auth record before testing.
6. **No Firestore/Storage rules or production deployment were exercised.** This checkpoint verifies Auth and local cart behavior only.
7. **Lint baseline remains 33 errors / 2 warnings.** These are pre-existing and unchanged; this checkpoint did not remediate them.

### Owner actions

1. Review and accept this runtime evidence.
2. Decide whether the implicit default Firebase persistence is acceptable or whether an explicit persistence configuration should be scheduled.
3. If independent server-side confirmation of test-user deletion is required, authorize a read-only Admin SDK or Console check of `iJ09XyXVsXfmL0J2z1xlG2SVoW43`.
4. Confirm which local and production origins should be authorized for the browser key; do not widen restrictions without review.
5. Keep production deployment blocked until separately authorized and until production-origin authentication is verified.

---

## 13. Final verdict and stop point

**PASS WITH LIMITATIONS**

The authorized local runtime verification succeeded against the genuine Firebase project:

- public browsing worked without authentication,
- no anonymous user was created by page loads or navigation,
- adding a product created exactly one anonymous user,
- the guest-cart handoff was bound to that exact UID,
- reload restored the same anonymous session and cart without a second sign-up,
- the disposable user was guardedly deleted, and
- test/build/lint match the established baseline exactly.

The limitations in Section 12 prevent an unqualified **PASS** but do not indicate a runtime authentication, cart-handoff, or identity-isolation defect.

No commit, push, merge, deployment, Firebase Console change, Firestore write, Storage upload, permanent account, or real reset email occurred.

**Stop here for owner review.**
