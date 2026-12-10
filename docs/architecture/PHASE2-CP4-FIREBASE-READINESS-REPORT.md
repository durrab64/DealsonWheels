# Deals on Wheels — Phase 2 CP4: Firebase Readiness Report

**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch:** `phase1/foundation`  
**Checked HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`  
**Date:** 2026-11-10  
**Change class:** Read-only verification plus documentation. No application source, Firebase configuration, dependencies, tests, security controls, or deployed environments were changed. No commit, push, merge, deployment, Firebase Console change, or account creation was performed.

---

## 1. Verdict

**READY WITH OWNER ACTIONS**

The Firebase Auth implementation and CP3 security controls are present and pass the established regression baseline. The local environment cannot yet initialize against the real Firebase project because all six local Firebase values are placeholder-like and mutually inconsistent. Local runtime authentication verification is therefore blocked until the owner supplies the genuine Firebase Web App configuration.

This is not a production release and does not authorize deployment. Production remains unverified and requires separate explicit owner approval.

---

## 2. Git baseline and final status

### Baseline observed before documentation changes

| Check | Result |
|---|---|
| Branch | `phase1/foundation` |
| HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Upstream | `origin/phase1/foundation` |
| Remote branch HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Local == remote | Yes |
| Working tree | Clean (`git status --porcelain=v1` returned no entries) |
| Local `main` | `60a70389f5a08d30bdd574470981fa90337d98e2` — untouched |
| `origin/main` | `0d0dba68c70e75af75feafa115077941077f6b3c` — untouched |
| `.env.local` ignored | Yes — `.gitignore:28:.env.*` |
| Tracked env/credential/service-account files | None found |
| Untracked env files | None found |
| Firebase SDK | `firebase@13.2.0` (direct dependency; one resolved version) |

Commands used included `git rev-parse`, `git ls-remote origin refs/heads/phase1/foundation`, `git status --porcelain=v1`, `git check-ignore -v .env.local`, `git ls-files`, and `npm ls firebase --depth=0`.

### Final Git status

Two documentation files are modified/created by this checkpoint. No other changes are present. Nothing was staged, committed, or pushed.

---

## 3. Firebase configuration validation matrix

The six expected variables were read from `.env.local` by a PowerShell classifier that emitted only presence, length bucket, placeholder markers, and format results. **No values were printed, copied into this report, or written to logs.**

| Variable | Present | Classification | Basic format validation |
|---|---|---|---|
| `VITE_FIREBASE_API_KEY` | Yes | Placeholder-like | Fails the expected `AIza` + 35-character Firebase browser-key shape |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes | Placeholder-like | Does not match `<project-id>.firebaseapp.com` or `<project-id>.web.app` |
| `VITE_FIREBASE_PROJECT_ID` | Yes | Placeholder-like | Fails expected Firebase project-ID character/length shape |
| `VITE_FIREBASE_STORAGE_BUCKET` | Yes | Placeholder-like | Does not match an expected `firebasestorage.app` or `appspot.com` bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Yes | Placeholder-like | Not numeric |
| `VITE_FIREBASE_APP_ID` | Yes | Placeholder-like | Fails `1:<numeric-sender>:web:<hex-app-id>` shape |

All six values contain placeholder markers. A non-empty value was not treated as valid.

### Cross-field consistency

| Consistency check | Result |
|---|---|
| Project ID matches auth domain | No |
| Project ID matches storage bucket | No |
| Messaging sender ID matches app ID prefix | No |
| A single coherent Firebase project can be identified locally | No |

**Conclusion:** the local configuration is structurally incomplete/invalid and cannot be used to identify or authenticate against the owner's Firebase project. No guessed project was used and no fabricated values were substituted.

---

## 4. SDK initialization and auth implementation

### Initialization behavior

- `src/firebase/config.js` reads the six `VITE_FIREBASE_*` variables.
- It throws a clear error when `apiKey`, `authDomain`, `projectId`, or `appId` is missing.
- `storageBucket` and `messagingSenderId` are passed to `initializeApp` but are **not** included in the required-variable check.
- `initializeApp(firebaseConfig)` is called once at module scope and exports the default app.
- There is no explicit `getApps()` duplicate-initialization guard. Under normal ESM/Vite module caching the module executes once, so duplicate initialization is not expected; this is not an explicit runtime guard and was not exercised against a real project.
- Missing required configuration fails app initialization rather than silently starting without Firebase.

### Provider and persistence behavior

- `firebaseAuthProvider.js` calls `getAuth(app)` once at module scope.
- Auth operations use the Firebase Auth API through the adapter: anonymous sign-in, email/password create and sign-in, sign-out, credential linking, password reset, current-user lookup, and auth-state subscription.
- `AuthContext` and `CartContext` import `authProvider` from `src/data/compose.js`; application contexts do not call Firebase Auth directly.
- `getAuth(app)` is called **without** `setPersistence(...)`. The implementation therefore relies on the Firebase Web SDK browser default, which is local persistence. The setting is not explicitly asserted in code and could not be runtime-verified in this checkpoint.
- If an explicit `browserLocalPersistence` guarantee is required, that is a future code change needing owner approval; no code was changed in CP4.

### Lazy anonymous authentication

- Page load initializes the auth-state listener only.
- `signInAnonymously()` is called only from `CartContext.addToCart()` through `ensureAnonymousSession()`.
- The cart and handoff are persisted synchronously before the asynchronous anonymous sign-in begins.
- Existing authentication restoration is handled through `onAuthStateChanged`; Firebase Auth is treated as authoritative, with `localStorage['user']` retained only as a transitional fallback.

### CP3 guest-cart handoff controls

The following remain intact and were not weakened:

- Versioned `dealsonwheels.guest-cart-handoff` schema (`version: 1`) with `pending`/`bound` states.
- A pending record is never automatically recoverable.
- Binding requires a non-empty UID; an already-bound record cannot be rebound to a different UID.
- Recovery requires an authenticated UID matching the bound UID.
- Recovery is explicit and refused for pending, mismatched, invalid, or empty records.
- `clearGuestHandoff(guard)` requires the `HANDOFF_CLEAR_GUARD` token reserved for verified migration.
- Logout clears the visible cart but preserves the persisted customer cart and does not clear the handoff.

---

## 5. Runtime verification

### Status: blocked by missing genuine configuration

No local dev server was run and no Firebase authentication was attempted. Running authentication against placeholder values would test a guessed/non-existent project and could create misleading results.

| Runtime check | Result |
|---|---|
| Firebase initializes against the real project | **Blocked** — no genuine local config |
| Unauthenticated public browsing works | Not runtime-verified in this checkpoint |
| Page load does not create an anonymous session | Not runtime-verified; static path and unit tests support the behavior |
| First guest cart addition triggers lazy anonymous auth | Not runtime-verified; static path and unit tests support the behavior |
| Anonymous session persists across reloads | Not runtime-verified; requires a real project and browser |
| Authentication state restoration works | Not runtime-verified; requires a real project and browser |

The passing unit tests cover the intended behavior with mocked Firebase, including no anonymous sign-in on page load, handoff persistence before sign-in, UID binding, mismatch refusal, recovery, and logout cart handling. Those tests do not replace a real-project runtime check.

### What the owner must supply

The owner must place the genuine Firebase Web App configuration values for the existing project into `.env.local`:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`

These are public Firebase Web App values, not Admin SDK credentials. The values must not be committed. After they are supplied, CP4 runtime verification must be repeated.

---

## 6. Security review

| Check | Finding |
|---|---|
| Firebase Admin SDK credential or service-account key in browser code | None found |
| Private-key / service-account / client-secret patterns in `src/` | None found |
| Vite variables beyond expected public Firebase Web App config | None — only the six Firebase variables plus the existing `import.meta.env.DEV` flag |
| `.env.local` tracked or staged | No |
| Secret values in this report or command output | No values emitted |
| Firebase Authentication as source of truth | Yes — `onAuthStateChanged` drives state; local profile is transitional |
| Client-controlled admin role / privilege escalation | None found; no client `role` or `isAdmin` assignment path in `src/` |
| Anonymous auth on ordinary page load | No — call path is limited to first cart addition |
| CP3 guest-cart handoff UID protections | Intact |
| Build output | `dist/` is Git-ignored; Vite injects public client config into built assets by design. No deployment occurred. |

### Notes / gaps

- The four-variable required check does not validate `storageBucket` or `messagingSenderId`. This does not block Firebase Auth, but future Storage/Messaging work should validate those values before use.
- No explicit `setPersistence` call exists; the approved `local` behavior currently depends on the SDK browser default.
- No explicit duplicate-app guard exists; normal ESM module caching makes a duplicate call unlikely.
- Password-reset adapter support exists, but there is no password-reset UI; this remains future work.

---

## 7. Regression verification

| Command | Outcome | CP3 baseline | Comparison |
|---|---|---|---|
| `npx vitest run --reporter=dot` | 10 files passed, **152 tests passed** | 152 passing | Match |
| `npm run build` | Successful; **2,146 modules transformed** | Successful | Match |
| `npm run lint` | **33 errors, 2 warnings** | 33 errors, 2 warnings | Match |

The build emitted the pre-existing chunk-size and browserslist/baseline-data warnings. No tests were weakened, skipped, or deleted. Lint findings are pre-existing and were not changed.

---

## 8. Evidence classification

### 1. Verified locally

- Git baseline, clean working tree, branch/remote synchronization, and untouched `main`.
- `.env.local` is ignored and not tracked/staged.
- All six Firebase variables are present but placeholder-like and format-invalid.
- Cross-field project consistency checks fail.
- Firebase SDK `13.2.0` is installed and locked.
- SDK initialization code, required-variable failures, adapter routing, lazy anonymous call path, and CP3 handoff controls.
- No Admin SDK/service-account material and no client-controlled admin role path in `src/`.
- 152 tests pass; build succeeds; lint remains at 33 errors / 2 warnings.

### 2. Owner-confirmed

- The Firebase project exists.
- Firebase Authentication is enabled.
- Anonymous Authentication is enabled.
- Email/Password Authentication is enabled.
- A Firebase Web App is configured.
- `.env.local` exists and is Git-ignored.
- The owner has not registered their customer account.
- Vercel remains the hosting platform.
- Firebase integration has not been deployed to production.
- Production deployment requires separate explicit approval.

### 3. Not independently verifiable

- Firebase Console provider state, authorized domains, API-key restrictions, and email templates.
- That the owner's Web App configuration corresponds to the intended project.
- Production/Vercel environment variables.
- Actual browser persistence and session restoration without genuine configuration.
- Actual behavior of the real Firebase project's authorized-domain and API-key settings.

### 4. Blocked by missing configuration

- Local initialization against the real Firebase project.
- Real anonymous sign-in and email/password flows.
- Page-load/no-session, lazy-sign-in, reload persistence, and auth-restoration runtime checks.
- Any local smoke test that depends on Firebase network behavior.

### 5. Future work

- Owner supplies genuine local Firebase Web App values; CP4 runtime verification is then repeated.
- Confirm or explicitly enforce local Auth persistence (`setPersistence`) if required.
- Add explicit duplicate-app hardening if desired.
- Validate optional `storageBucket` / `messagingSenderId` before Storage or Messaging work.
- Password-reset UI and Firebase email-template configuration.
- Vercel production environment variables and separate deployment approval.
- CP5 and all Firestore, Security Rules, Storage, Functions, cart migration, and payment work — not started.

---

## 9. Files changed

| File | Change |
|---|---|
| `docs/architecture/PHASE2-CP4-FIREBASE-PROJECT-SETUP.md` | Added a factual status update marking the original preparation content as historical and pointing to this report. No secrets added. |
| `docs/architecture/PHASE2-CP4-FIREBASE-READINESS-REPORT.md` | Created this report. |

### Pre-edit source-only snapshot

Created before documentation edits:

| Item | Value |
|---|---|
| Directory | `C:\Users\durra\Downloads\Compressed\DealsonWheels-phase1-backups\20261110-180728-p2cp4-readiness-pre` |
| Archive | `source-only.zip` |
| Files | 204 |
| Size | 121,112,372 bytes |
| SHA-256 | `2C835235DDC46D70C8BEDE70432B3085ECE81B1E0A083824DA05C9E59599B944` |
| `.env*` files in snapshot | 0 |

Excluded from the snapshot: `node_modules`, `dist`, `.git`, `.env`, `.env.local`, and credential/key file patterns.

---

## 10. Owner actions still required

1. Replace all six placeholder values in `.env.local` with the genuine Firebase Web App configuration for the existing project.
2. Confirm (or correct) that the project ID, auth domain, storage bucket, sender ID, and app ID all belong to the same Firebase project and Web App.
3. Confirm Firebase Console authorized domains include `localhost` for development and the intended Vercel/custom domain for later production use.
4. Confirm API-key application/API restrictions are appropriate; do not treat the public web API key as a server secret.
5. Re-run CP4 runtime verification after the values are supplied. Do not deploy or create owner accounts as part of this checkpoint.
6. Decide whether relying on the Firebase SDK's default `local` persistence is acceptable, or approve an explicit persistence change in a later code checkpoint.
7. Keep Vercel/Firebase production deployment blocked until a separate explicit approval is given.

---

## 11. Final verdict

**READY WITH OWNER ACTIONS**

Code, adapter routing, lazy-auth design, CP3 handoff protections, and regression results are ready. Genuine local Firebase configuration is missing, so real-project runtime readiness is **not yet verified** and remains blocked pending owner-supplied values.

**Stop here. CP4 does not authorize CP5 work or deployment.**
