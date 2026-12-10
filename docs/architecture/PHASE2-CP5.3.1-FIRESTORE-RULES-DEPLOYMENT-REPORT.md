# PHASE2-CP5.3.1 Firestore Rules Deployment Report

**Verdict: DEPLOYED**

## 1. Pre-deployment Checks

| Check | Result |
|-------|--------|
| Repository branch | `phase1/foundation` |
| Repository HEAD | `ea2f4b0 docs(cp3): clarify release commit verification` |
| Upstream/remote HEAD match | Confirmed |
| `firestore.rules` inspected | Yes — matches emulator-verified source |
| `firebase.json` inspected | Yes — points to `firestore.rules` |
| CP5.3 report read | Yes |
| Rules match emulator-tested source | Yes — same `firestore.rules` that passed 30/30 emulator tests |
| Firebase CLI authenticated | Yes — logged in as `mhdurrabrehan@gmail.com` |
| Target project confirmed | `dealsonwheels-92e55` (DealsOnWheels) |
| Emulator tests rerun | **30/30 passed** (re-verified immediately before deployment) |

## 2. Deployment

**Command executed:**

```
firebase deploy --only firestore:rules --project dealsonwheels-92e55
```

**Deployment result:**

```
=== Deploying to 'dealsonwheels-92e55'...

i  deploying firestore
i  firestore: ensuring required API firestore.googleapis.com is enabled...
!  firestore: missing required API firestore.googleapis.com. Enabling now...
i  firestore: ensuring required API firestore.googleapis.com is enabled...
i  firestore: Creating the new Firestore database (default)...
i  cloud.firestore: checking firestore.rules for compilation errors...
!  [W] undefined:undefined - Ruleset uses old version (version [1]). Please update to the latest version (version [2]).
+  cloud.firestore: rules file firestore.rules compiled successfully
i  firestore: uploading rules firestore.rules...
+  firestore: released rules firestore.rules to cloud.firestore

+  Deploy complete!

Project Console: https://console.firebase.google.com/project/dealsonwheels-92e55/overview
```

**Deployment timestamp:** Wed Nov 11 2026 (execution time)

**Deployed resource scope:** Firestore Security Rules only (`firestore:rules`)

**What was NOT deployed:**
- Hosting
- Functions
- Storage rules
- Firestore indexes
- Any other Firebase resource

## 3. Warnings and Limitations

| Item | Detail |
|------|--------|
| Rules version | Ruleset uses version [1]; Firebase recommends version [2]. This is a warning, not an error — rules compiled and deployed successfully. Consider adding `rules_version = '2';` at the top of `firestore.rules` and redeploying to address. |
| Live authorization behavior | Not tested post-deployment. Security was verified against the local Firestore Emulator (30/30 tests passed). Live production authorization has not been exercised. |
| Firestore database | A new Firestore database (default) was created during deployment since none existed previously. |
| No cart provider implemented | No client-side Firestore cart writes will occur until CP5.2B implements the provider and `compose.js` switches from localStorage. |

## 4. Deployed Rules Summary

The deployed `firestore.rules` enforces:

- **Default-deny:** All collections/documents inaccessible unless explicitly allowed
- **Cart document (`carts/{uid}`):** Read/create/update/delete restricted to authenticated owner where `request.auth.uid == uid`
- **Cart line subcollection (`carts/{uid}/items/{productId}`):** Same UID isolation; catalog entries require `productId == doc ID`; legacy entries allow `productId == null`
- **Money validation:** `currency == 'PKR'`, `amountMinor` is non-negative integer
- **Quantity validation:** Integer in `[1, 99]`, `overflowQuantity` non-negative integer
- **Key whitelisting:** Unexpected fields rejected on both cart and item documents
- **Ownership immutability:** `uid` field cannot be changed after creation
- **Default-deny for all non-cart collections:** Admin/protected collections not exposed

## 5. Final Git Status

Working tree unchanged except for pre-existing CP4/CP4.1/CP5.0/CP5.1/CP5.1.2/CP5.2A.1 changes plus new CP5.3 files:

**New files (untracked):**
- `firestore.rules` — Firestore Security Rules (deployed)
- `firebase.json` — Firestore emulator + rules configuration
- `src/data/firestore.rules.test.js` — 30 Security Rules tests
- `scripts/run-rules-tests.mjs` — Emulator test runner script
- `docs/architecture/PHASE2-CP5.3-FIRESTORE-SECURITY-RULES-REPORT.md` — CP5.3 report
- `docs/architecture/PHASE2-CP5.3.1-FIRESTORE-RULES-DEPLOYMENT-REPORT.md` — This report

**Modified files (pre-existing, untouched):**
- `package.json`, `package-lock.json` — dev dependencies added during CP5.3 setup
- All CP4/CP4.1/CP5.0/CP5.1/CP5.1.2/CP5.2A.1 working-tree changes

No commits or pushes were performed.

## 6. Verdict

**DEPLOYED** — Firestore Security Rules are deployed to `dealsonwheels-92e55` and compiled successfully. The rules enforce strict UID-scoped cart isolation, document and item validation, default-deny for all non-cart collections, and protection against ownership spoofing. All 30 emulator tests passed before deployment. No hosting, functions, or other Firebase resources were deployed. No commits or pushes were made.
