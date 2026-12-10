# CP7.5 — Production Configuration & Controlled Preview Preparation

**Checkpoint:** CP7.5
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-15
**Status:** Assessment complete, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed. `.env.local` was not
read or printed.

---

## 1. Firebase project access verification

- Firebase CLI authenticated and accessible.
- Project `dealsonwheels-92e55` (DealsOnWheels) confirmed as current project.
- 3 projects total in account: dealsonwheels-92e55, kaamwala-12512, sledge-classroom.
- `.firebaserc` targets `dealsonwheels-92e55` ✅
- Auth, Firestore, Functions, App Check configuration accessible via Console.

Status: **VERIFIED**

---

## 2. App Check and Auth configuration

### App Check
- Module: `src/firebase/appCheck.js` (CP7.3)
- Integrated: `src/App.jsx` (CP7.3.1)
- Activates only with `VITE_APP_CHECK_SITE_KEY`
- Emulator-safe
- Status: **IMPLEMENTED, REQUIRES CONSOLE CONFIGURATION**

### Console setup steps
1. Firebase Console → App Check → Register web app with reCAPTCHA v3
2. Add production domain and preview domain to allowed domains
3. Set `VITE_APP_CHECK_SITE_KEY` in Vercel production env vars
4. Verify App Check tokens in browser console
5. Enable enforcement on callable Functions via Firebase Console

### Auth authorized domains
- Production domain must be added to Firebase Auth authorized domains
- Preview domain (Vercel) must also be added
- Status: **REQUIRES CONSOLE CONFIGURATION**

---

## 3. Rate-limiting decision

**Decision: NOT IMPLEMENTED**

Rationale:
- Existing protections: authentication, authorization (admin claims), idempotency,
  transaction safety, revision fencing.
- A server-side rate limiter would require additional Firestore writes per
  request, increasing cost and complexity.
- The current architecture does not have a natural rate-limiting store.
- Implementing a weak in-memory limiter would be ineffective across multiple
  function instances.

Recommendation: Implement rate limiting in a future checkpoint if abuse is
observed in production. Use Cloud Armor or Firebase App Check enforcement
as the first line of defense.

---

## 4. Monitoring preparation

### Structured logging
- Cloud Functions use `console.log`/`console.error` for logging.
- No passwords, tokens, or sensitive data in logs.
- Status: **IMPLEMENTED (basic)**

### Recommended alerts
1. Cloud Function error rate > 5% for 5 minutes
2. Order creation failure rate > 10% for 10 minutes
3. Guest migration failure rate > 20% for 10 minutes
4. Unauthorized admin operation attempts > 5 per hour
5. COD collection failures > 3 per day

### Notification destinations
- Email to project owner
- Optional: Slack/PagerDuty integration

Status: **REQUIRES CONSOLE CONFIGURATION**

---

## 5. Admin bootstrap readiness

- Script: `scripts/bootstrap-admin.js`
- Requires: `GOOGLE_APPLICATION_CREDENTIALS` or default GCP credentials
- Verifies user exists before setting claim
- Preserves existing claims
- Requires operator confirmation
- Status: **IMPLEMENTED, NOT EXECUTED, REQUIRES OWNER APPROVAL**

### Owner-run command
```bash
GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json \
  FIREBASE_PROJECT_ID=dealsonwheels-92e55 \
  node scripts/bootstrap-admin.js <FIREBASE_AUTH_UID>
```

---

## 6. Vercel preview configuration

### Required production environment variables
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_APP_CHECK_SITE_KEY` (optional)

### Variables that must NOT be set in preview/production
- `VITE_FIRESTORE_EMULATOR_HOST`
- `VITE_FIRESTORE_EMULATOR_PORT`
- `VITE_FUNCTIONS_EMULATOR_HOST`
- `VITE_FUNCTIONS_EMULATOR_PORT`
- `VITE_USE_FIRESTORE_EMULATOR`

### Staging vs production Firebase
**Recommendation: Use a separate Firebase staging project for preview testing.**

Rationale: Preview deployments with real Firebase configuration would create
real orders, carts, and user accounts in the production database. This
could contaminate production data and trigger real notifications.

If a separate staging project is not feasible, preview deployments should
use emulator mode (not recommended for Vercel) or be restricted to
internal testing only.

### Vercel CLI
- Not authenticated in this environment.
- Manual dashboard configuration required.

Status: **REQUIRES MANUAL DASHBOARD CONFIGURATION**

---

## 7. Checkout safety findings

- COD is the only payment method (clearly displayed)
- Subtotal is shown in PKR integer paisa
- No tax, shipping, or delivery charges are applied (clearly communicated)
- Server-side price resolution prevents forged prices
- Cart cleared only after successful order creation
- Failed requests preserve the cart

### Business policy limitations
- No shipping/delivery charges (free delivery assumed)
- No tax calculation
- No delivery timeframes
- No return/refund policy
- No customer support contact info

These are business decisions, not technical blockers.

---

## 8. Browser smoke-test plan (for future preview)

### Already verified in emulators
- Cart operations (add, update, remove, clear)
- Guest-to-customer migration
- COD order creation and idempotency
- Security rules (cart, order, migration)
- Catalog parity

### Requires real browser + configured preview
- Public browsing without authentication
- Product detail and stable product IDs
- Guest cart creation and persistence across reload
- Guest-to-account migration UI flow
- Registration, login, logout, password reset
- Customer order history and order detail isolation
- Checkout validation and server-side pricing
- Admin authorization and order operations
- Mobile navigation and responsive layouts
- App Check behavior (token generation)
- Console errors and failed network requests

---

## 9. Verification

### Emulator suites (together, `--no-file-parallelism`)
```
Test Files  6 passed (6)
Tests       101 passed (101)
```

### Non-emulator suite (emulators stopped)
```
Test Files  22 passed (22)
Tests       295 passed | 98 skipped (393)
```

### Build
```
✓ built in 12.07s
```

### Lint
```
✖ 35 problems (33 errors, 2 warnings)
```

### Client bundle scan
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

### Firebase CLI
- Authenticated: Yes (3 projects accessible)
- Current project: dealsonwheels-92e55

---

## 10. Manual Console actions required

1. Firebase Console → App Check: Register web app
2. Firebase Console → Authentication: Add production + preview domains
3. Firebase Console → Functions: Enable App Check enforcement (after verification)
4. Vercel Dashboard: Set production environment variables
5. Vercel Dashboard: Set preview environment variables (or use staging project)
6. Google Cloud Console → Monitoring: Create alert policies
7. Run admin bootstrap script with service account credentials

---

## 11. Owner decisions required

1. **Staging Firebase project**: Create separate staging project or use
   production with restricted access?
2. **Shipping/delivery charges**: Free or charged?
3. **Tax policy**: Calculate and display tax?
4. **Delivery timeframes**: Show estimated delivery dates?
5. **Return/refund policy**: Implement returns?
6. **Customer support**: Add contact information?
7. **COD collection process**: How does admin confirm payment collection?

---

## 12. GO / NO-GO for controlled preview

### Verdict: NO-GO (for production), CONDITIONAL GO (for controlled preview)

**Controlled preview is possible IF:**
1. Vercel preview deployment is configured with correct env vars
2. Preview uses a separate Firebase staging project (or emulator mode)
3. App Check is configured (optional for preview)
4. Admin user is bootstrapped in staging project
5. Smoke tests are executed and pass

**Production remains NO-GO** until:
1. All manual Console actions complete
2. Business decisions resolved
3. Monitoring configured
4. Production smoke tests pass

---

## Classification summary

| Item | Classification |
|------|---------------|
| Application code | IMPLEMENTED AND VERIFIED |
| Security rules | IMPLEMENTED AND VERIFIED |
| Cloud Functions | IMPLEMENTED AND VERIFIED |
| Firestore indexes config | IMPLEMENTED, LOCALLY VERIFIED |
| App Check module | IMPLEMENTED, REQUIRES CONSOLE CONFIGURATION |
| .firebaserc | IMPLEMENTED, VERIFIED |
| Admin bootstrap script | IMPLEMENTED, REQUIRES OWNER APPROVAL |
| Rate limiting | NOT IMPLEMENTED |
| Monitoring/alerting | NOT IMPLEMENTED |
| Vercel preview config | REQUIRES MANUAL DASHBOARD CONFIGURATION |
| Staging Firebase project | REQUIRES OWNER DECISION |
| Shipping/tax/delivery policy | REQUIRES OWNER DECISION |
| Production deployment | NOT VERIFIED |

---

**Stop for owner review. No production deployment, Firebase deployment, index
deployment, App Check enforcement, admin bootstrap execution, commit, or push
has been performed.**
