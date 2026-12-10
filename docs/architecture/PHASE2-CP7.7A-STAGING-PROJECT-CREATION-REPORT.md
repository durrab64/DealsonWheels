# CP7.7A — Firebase Staging Project Creation

**Checkpoint:** CP7.7A
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-20
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Preflight

- Branch: `phase1/foundation` ✅
- HEAD: `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` ✅
- Firebase CLI authenticated ✅
- 3 existing projects: dealsonwheels-92e55, kaamwala-12512, sledge-classroom
- Proposed staging project ID `dealsonwheels-staging-92e55` did not exist ✅
- Production project `dealsonwheels-92e55` confirmed unchanged ✅

---

## 2. Staging project created

- Project ID: `dealsonwheels-staging-92e55`
- Display name: `DealsOnWheels Staging`
- Project number: `163511973200`
- Firebase Console: https://console.firebase.google.com/project/dealsonwheels-staging-92e55

---

## 3. Project registration

### .firebaserc
```json
{
  "projects": {
    "default": "dealsonwheels-92e55",
    "staging": "dealsonwheels-staging-92e55"
  }
}
```

- Production alias `default` → `dealsonwheels-92e55` (unchanged) ✅
- Staging alias `staging` → `dealsonwheels-staging-92e55` (new) ✅

### Web App registered
- App ID: `1:163511973200:web:4696e8ead91f6ab4a3a855`
- Display name: `DealsOnWheels Staging Web`
- SDK config retrieved (values not printed)

---

## 4. Verification

- Staging project exists and is accessible ✅
- Production project still exists and unchanged ✅
- `default` alias targets production ✅
- `staging` alias targets staging ✅
- No Firebase resources deployed ✅
- No production data modified ✅
- No billing enabled ✅

---

## 5. Outstanding setup decisions

1. **Firestore database region**: Not yet created (requires owner decision on region).
2. **Firestore rules deployment**: Not deployed to staging yet.
3. **Firestore indexes deployment**: Not deployed to staging yet.
4. **Cloud Functions deployment**: Not deployed to staging yet.
5. **Auth authorized domains**: Not configured for staging.
6. **App Check**: Not configured for staging.
7. **Admin bootstrap**: Not executed (requires staging project setup first).
8. **Vercel preview env vars**: Not configured.

---

## 6. Verdict

**STAGING PROJECT CREATED AND REGISTERED**

Firebase staging project `dealsonwheels-staging-92e55` created successfully.
CLI alias `staging` added. Web app registered. Production project unchanged.
No resources deployed. No data written. Stopped for owner review.
