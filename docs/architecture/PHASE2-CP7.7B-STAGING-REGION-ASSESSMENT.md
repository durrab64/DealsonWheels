# CP7.7B — Staging Database Region Compatibility Assessment

**Checkpoint:** CP7.7B
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-20
**Status:** Assessment complete, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed.

---

## 1. Cloud Functions configuration

### Current region configuration
- Functions use `onCall` from `firebase-functions/v2/https` without specifying
  a `region` option.
- Default region: `us-central1` (Firebase Functions default).
- No region is explicitly configured in `firebase.json` or function definitions.
- Functions source: `functions/src/index.js` and `functions/src/checkout.js`.

### Functions inventory
| Function | Region (default) |
|----------|-----------------|
| createGuestCartClaim | us-central1 |
| getGuestCartMigrationPreview | us-central1 |
| confirmGuestCartMigration | us-central1 |
| createOrder | us-central1 |
| updateOrderStatus | us-central1 |
| confirmPaymentCollection | us-central1 |

---

## 2. Staging project resource location

- Project: `dealsonwheels-staging-92e55`
- Default resource location: **Not specified** (no Firestore database created yet)
- Resources created: hosting site only
- No App Engine, Firestore, or Functions resources exist yet

This means the Firestore database location is still open for selection. No
region is locked in.

---

## 3. Candidate regions

### asia-south1 (Mumbai, India)
- Closest major GCP region to Pakistan
- Firestore available: Yes
- Cloud Functions available: Yes
- Latency to Pakistan: ~30-50ms
- App Engine available: Yes

### asia-south2 (Delhi, India)
- Also close to Pakistan
- Firestore available: Yes
- Cloud Functions available: Yes
- Latency to Pakistan: ~30-50ms
- App Engine available: Yes

Both regions are available and suitable. `asia-south1` (Mumbai) is generally
recommended as it has broader service availability and more established
infrastructure.

---

## 4. Alignment with current architecture

### Current state
- Functions: `us-central1` (default)
- Firestore: not yet created (location open)
- Client: no region-specific configuration

### Recommendation
**Use `asia-south1` (Mumbai) for both Firestore and Functions.**

Reasons:
1. Closest major GCP region to Pakistan (target market).
2. Firestore and Functions in the same region minimize cross-region latency.
3. Consistent with the project's target audience (Pakistani automotive market).

### Required changes
If `asia-south1` is chosen:
1. Update all `onCall` definitions in `functions/src/index.js` and
   `functions/src/checkout.js` to specify `region: 'asia-south1'`.
2. Create Firestore database in `asia-south1`.
3. Update client-side Firebase config if region-specific endpoints are needed
   (not required for standard Firestore/Firebase Auth).

### Code change example
```javascript
exports.createOrder = onCall({ region: 'asia-south1' }, async (request) => {
  // ...
});
```

This is a code change that should be made before staging deployment.

---

## 5. Risk assessment

| Risk | Severity | Mitigation |
|------|----------|------------|
| Functions in us-central1, Firestore in asia-south1 | Medium | Cross-region latency (~200ms). Acceptable for development. |
| Region change requires code update | Low | Simple onCall option change. |
| No region lock yet | Low | Can choose either region freely. |

---

## 6. Recommendation

**Recommended region: `asia-south1` (Mumbai)**

- Create Firestore database in `asia-south1`.
- Update Cloud Functions to deploy to `asia-south1`.
- Keep Functions and Firestore in the same region for optimal performance.
- No changes needed to client-side configuration.

---

## 7. Owner decision required

1. Confirm `asia-south1` (Mumbai) or choose `asia-south2` (Delhi).
2. Approve the code change to specify region in `onCall` definitions.
3. Approve Firestore database creation in the selected region.

No resources created or modified during this assessment.
