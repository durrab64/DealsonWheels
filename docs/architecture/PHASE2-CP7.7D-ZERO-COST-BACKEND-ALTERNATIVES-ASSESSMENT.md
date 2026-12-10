# PHASE2-CP7.7D — Zero-Cost Backend Alternatives Assessment

**Checkpoint:** CP7.7D
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-20
**Status:** Assessment complete, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed.

---

## 1. Executive verdict

**No single backend option satisfies all requirements simultaneously.**

The existing Firebase Cloud Functions architecture provides the security,
transactional guarantees, and feature set needed for a commercial ecommerce
platform. However, deploying Cloud Functions requires the Blaze (pay-as-you-go)
plan, which the owner has explicitly rejected.

The two genuinely free alternatives evaluated (Cloudflare Workers and Vercel
Hobby) each have critical limitations:

- **Cloudflare Workers Free**: Commercial use is permitted, and the free tier
  is generous (100,000 requests/day). However, the Firebase Admin SDK does
  not run in the Workers V8 isolate runtime. Replacing it with Firestore REST
  API + WebCrypto JWT signing would require substantial reimplementation and
  would lose transactional guarantees that the current architecture depends on.

- **Vercel Hobby**: The Terms of Service explicitly state "You shall only use
  the Services under a Hobby plan for your personal or non-commercial use."
  A commercial ecommerce platform violates this term. Using Vercel Hobby for
  live commercial DealsOnWheels would breach the ToS.

**Recommendation: Preserve the working Firebase implementation and continue
local emulator development.** Do not compromise security or violate provider
terms. The owner must either accept the Blaze plan (with cost controls) or
wait for a genuinely free commercial-eligible backend to become available.

---

## 2. Existing backend requirements

### Callable Cloud Functions (6 total)

| Function | Auth | Admin | Transaction | Idempotency |
|----------|------|-------|-------------|-------------|
| createGuestCartClaim | Anonymous | No | Yes | Lock-based |
| getGuestCartMigrationPreview | Customer | No | No (read) | N/A |
| confirmGuestCartMigration | Customer | No | Yes | Yes |
| createOrder | Customer | No | Yes | Key-based |
| updateOrderStatus | Admin | Yes | No | N/A |
| confirmPaymentCollection | Admin | Yes | No | Yes |

### Critical capabilities to preserve
1. **Firebase ID token verification** with custom claims (admin)
2. **Firestore transactions** for atomic cart migration and order creation
3. **Idempotency** for order creation and migration
4. **Server-side price resolution** from canonical catalog
5. **Revision fencing** for cart concurrency
6. **Guest cart claim** security (expiry, replay protection, UID binding)
7. **Audit logging** for migrations and order status changes

### Dependencies
- `firebase-admin` ^12.7.0 (requires Node.js 22+, service account credentials)
- `firebase-functions` ^6.1.0 (Cloud Functions v2 runtime)
- `mergeCart.js` (shared cart merge logic)

### Firestore Security Rules
- Default-deny policy
- UID-scoped cart access
- Admin custom-claim enforcement
- Order read/write restrictions
- Idempotency record protection

---

## 3. Provider comparison table

| Criterion | Cloudflare Workers Free | Vercel Hobby | Firebase Functions (Spark) | Firebase Functions (Blaze) |
|-----------|------------------------|--------------|---------------------------|---------------------------|
| **Commercial use allowed** | Yes | **No** (personal/non-commercial only) | N/A (not deployable) | Yes |
| **Payment card required** | No | No | No | Yes (billing account) |
| **Free requests** | 100,000/day | 1,000,000/month | N/A | Pay per use |
| **CPU time** | 10ms/invocation | 4 hours/month | N/A | 5 min |
| **Memory** | 128MB | 360 GB-hrs | N/A | 128MB |
| **Node.js compatibility** | V8 isolates (not full Node) | Node.js runtime | Node.js 22 | Node.js 22 |
| **Firebase Admin SDK** | **Not compatible** | Compatible | Compatible | Compatible |
| **Firestore transactions** | REST API only (no native) | Native (via Admin SDK) | Native | Native |
| **ID token verification** | REST API or WebCrypto | Native (via Admin SDK) | Native | Native |
| **Custom claims** | Manual JWT verification | Native (via Admin SDK) | Native | Native |
| **Regional availability** | Global edge | Global edge | us-central1 default | Configurable |
| **Pakistan latency** | Good (edge) | Good (edge) | ~200ms (us-central1) | Configurable (asia-south1) |
| **Commercial ecommerce** | ✅ Permitted | ❌ Prohibited by ToS | N/A | ✅ Permitted |

---

## 4. Official documentation and pricing references

### Cloudflare Workers
- **Limits**: https://developers.cloudflare.com/workers/platform/limits/
- **Pricing**: https://developers.cloudflare.com/workers/platform/pricing/
- **Terms**: Cloudflare Terms of Service (https://www.cloudflare.com/terms/)
- **Commercial use**: Permitted on Free plan (no commercial restriction found)
- **Payment card**: Not required for Free plan
- **Free tier**: 100,000 requests/day, 10ms CPU time, 128MB memory, 50 subrequests/invocation
- **Access date**: 2026-11-20

### Vercel Hobby
- **Plan docs**: https://vercel.com/docs/plans/hobby
- **Terms of Service**: https://vercel.com/legal/terms
- **Fair Use Guidelines**: https://vercel.com/docs/limits/fair-use-guidelines
- **Commercial use**: **Explicitly prohibited** — "You shall only use the Services under a Hobby plan for your personal or non-commercial use."
- **Payment card**: Not required for Hobby plan
- **Free tier**: 1,000,000 function invocations/month, 4 CPU-hrs, 360 GB-hrs memory
- **Access date**: 2026-11-20

### Firebase
- **Admin SDK setup**: https://firebase.google.com/docs/admin/setup
- **Cloud Functions pricing**: https://firebase.google.com/pricing
- **Spark plan**: Free, no billing required, but Cloud Functions deployment requires Blaze
- **Blaze plan**: Pay-as-you-go, requires billing account
- **Access date**: 2026-11-20

---

## 5. Security and compatibility analysis

### Cloudflare Workers Free — Detailed Analysis

**Strengths:**
- Commercial use permitted on free tier
- No payment card required
- Global edge network (good latency to Pakistan)
- 100,000 requests/day sufficient for initial launch
- Secrets management via Wrangler secrets (encrypted)

**Critical limitations:**
1. **Firebase Admin SDK incompatibility**: The Admin SDK requires Node.js runtime
   (native modules, file system access, etc.). Workers run in V8 isolates with
   limited Node.js compatibility. The `firebase-admin` package cannot be
   imported directly.

2. **Firestore access via REST API**: Possible but requires:
   - Service account JWT signing with WebCrypto (RS256)
   - Manual token refresh and caching
   - No native transaction support (Firestore REST API has limited transaction
     semantics via `beginTransaction`/`commit` endpoints)
   - No real-time listeners
   - Manual retry logic for transient failures

3. **ID token verification**: Possible via Firebase Auth REST API
   (`https://identitytoolkit.googleapis.com/v1/accounts:lookup`) with the ID
   token as a query parameter, or via JWT verification using the public keys
   from `https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com`.

4. **Custom claims**: Must be extracted from the verified ID token JWT payload.
   No Admin SDK method to set claims (would require Google Cloud IAM API).

5. **CPU time limit**: 10ms per invocation on free tier. Firestore REST API
   calls count as network I/O (not CPU time), but JWT signing and JSON parsing
   consume CPU. Complex transactions (migration with 40+ items) may exceed
   10ms CPU.

6. **Subrequest limit**: 50 subrequests per invocation. Migration of a cart
   with 40 items requires ~80+ subrequests (reads + writes). This exceeds the
   limit.

7. **Memory**: 128MB per isolate. Should be sufficient for the current
   workload.

**Verdict for Cloudflare Workers**: **Technically possible but impractical.**
The loss of native Firestore transactions, the 50 subrequest limit, the 10ms
CPU limit, and the complexity of reimplementing Admin SDK functionality via
REST API make this a high-risk, high-effort migration. The resulting system
would be less reliable and more complex than the current Firebase Functions
implementation.

### Vercel Hobby — Detailed Analysis

**Strengths:**
- Node.js runtime (full Firebase Admin SDK compatibility)
- 1,000,000 function invocations/month (sufficient)
- 4 CPU-hours/month (sufficient)
- No payment card required
- Good integration with existing Vite/React frontend

**Critical limitation:**
- **Terms of Service explicitly prohibit commercial use on Hobby plan:**
  "You shall only use the Services under a Hobby plan for your personal or
  non-commercial use."

A live commercial ecommerce platform (DealsOnWheels) violates this term.
Using Vercel Hobby for production would breach the ToS and risk account
termination.

**Verdict for Vercel Hobby**: **Unsuitable for live commercial use.**
While technically capable, the ToS prohibition on commercial use makes this
option non-viable for a business platform. Vercel Pro ($20/month) would be
required, which violates the zero-cost constraint.

### Firebase Functions on Spark Plan
- Cloud Functions deployment **requires** the Blaze plan.
- Spark plan allows emulator-based development and testing only.
- No production deployment possible on Spark.
- Status: **Not available for production.**

### Firebase Emulators
- Local development and testing only.
- Not publicly accessible.
- Useful for development but not a production backend.
- Status: **Development tool only.**

---

## 6. Recommended architecture

**Recommendation: Preserve the working Firebase implementation and continue
local emulator development.**

Rationale:
1. The existing Firebase Functions implementation is production-quality with
   comprehensive test coverage (101 emulator tests).
2. No genuinely free, commercially eligible alternative provides equivalent
   functionality without significant security or reliability compromises.
3. Cloudflare Workers Free, while commercially eligible, cannot run the
   Firebase Admin SDK and would require a complex, less reliable reimplementation
   that loses transactional guarantees.
4. Vercel Hobby is explicitly prohibited for commercial use by its ToS.
5. The owner's zero-cost constraint is legitimate, but no current provider
   offers a free tier that supports this level of backend functionality for
   commercial use.

**Alternative if the owner wants a public preview:**
- Use Vercel Hobby for the **frontend only** (static hosting is allowed for
  personal/non-commercial projects, though this is still a gray area for a
  commercial platform).
- Keep the backend on Firebase Emulators (local only).
- Do not accept real customer orders.

**Alternative if the owner wants a production backend:**
- Accept the Blaze plan with strict cost controls (budget alerts, spending
  limits, minimal function invocations).
- Or wait for Firebase to offer a free tier for Cloud Functions (unlikely in
  the near term).

---

## 7. Migration impact

If the owner decides to pursue Cloudflare Workers (the only commercially
eligible free option), the migration would be:

### Scope: LARGE
- **Estimated effort**: 4-8 weeks of development
- **Risk level**: High

### Files/modules requiring modification
1. `functions/src/index.js` — Rewrite all 3 migration functions using
   Firestore REST API + WebCrypto
2. `functions/src/checkout.js` — Rewrite all 3 order functions
3. `functions/src/mergeCart.js` — Reimplement merge logic (pure JS, reusable)
4. `functions/src/catalog.js` — Reusable (pure data)
5. `src/data/guestCartClaim.js` — Update function URLs and region
6. `src/data/orderService.js` — Update function URLs and region
7. All test files — Rewrite emulator tests for Workers

### Operations requiring replacement
- `admin.auth().getUser()` → Firebase Auth REST API
- `admin.auth().setCustomUserClaims()` → Google Cloud IAM API (not available
  via REST for custom claims)
- `db.runTransaction()` → Firestore REST API `beginTransaction`/`commit`
- `admin.firestore.FieldValue.serverTimestamp()` → Client-side timestamp
- `admin.firestore.Timestamp.now()` → Client-side timestamp

### Tests requiring changes
- All 6 emulator test files would need complete rewrites
- New tests for JWT signing, REST API error handling, retry logic
- No emulator equivalent for Workers (would need miniflare or wrangler dev)

### Additional operational risks
- Loss of native transaction guarantees
- Complex retry and error handling
- No real-time Firestore listeners
- Manual credential rotation
- 10ms CPU limit may cause timeouts on complex operations
- 50 subrequest limit may cause failures on large carts
- No Cloud Logging integration (Workers have their own logging)

---

## 8. Explicit blockers and unresolved questions

### Blockers
1. **No free, commercially eligible backend** provides equivalent
   functionality to Firebase Cloud Functions.
2. **Cloudflare Workers** cannot run Firebase Admin SDK and would require
   a complex, less reliable reimplementation.
3. **Vercel Hobby** prohibits commercial use by ToS.
4. **Firebase Functions** require Blaze plan (billing).

### Unresolved questions
1. Is the owner willing to accept the Blaze plan with strict cost controls?
2. Is the owner willing to reduce the backend feature set to fit within
   free-tier limitations?
3. Is there a budget for even minimal hosting costs ($5-20/month)?
4. Would the owner consider a serverless backend on a free tier with
   reduced functionality?

---

## 9. Next checkpoint recommendation

**Recommended: Continue with Firebase emulator-based development.**

Do not attempt to migrate to a free backend that cannot support the required
security and transactional guarantees. The current Firebase implementation
is production-quality and should be preserved.

If the owner wants a public preview:
1. Deploy the frontend to Vercel (static hosting only, no backend calls)
2. Keep the backend on Firebase Emulators (local)
3. Do not accept real customer orders
4. Document the limitation clearly

If the owner wants a production backend:
1. Accept the Blaze plan with strict cost controls
2. Enable budget alerts and spending limits
3. Deploy with monitoring
4. Scale based on actual usage

---

## Classification summary

| Item | Classification |
|------|---------------|
| Firebase Functions implementation | IMPLEMENTED AND VERIFIED |
| Cloudflare Workers compatibility | NOT VERIFIED (Admin SDK incompatible) |
| Vercel Hobby commercial use | NOT PERMITTED (ToS violation) |
| Firebase Blaze plan | REQUIRES OWNER DECISION (cost) |
| Emulator-only development | IMPLEMENTED AND VERIFIED |
| Production backend | BLOCKED (no free commercial option) |

---

## Official source URLs

1. Cloudflare Workers Limits: https://developers.cloudflare.com/workers/platform/limits/
2. Cloudflare Workers Pricing: https://developers.cloudflare.com/workers/platform/pricing/
3. Vercel Hobby Plan: https://vercel.com/docs/plans/hobby
4. Vercel Terms of Service: https://vercel.com/legal/terms
5. Vercel Fair Use Guidelines: https://vercel.com/docs/limits/fair-use-guidelines
6. Firebase Admin SDK Setup: https://firebase.google.com/docs/admin/setup
7. Firebase Pricing: https://firebase.google.com/pricing

Access dates: 2026-11-20

---

## Limitations

- Cloudflare Workers Node.js compatibility was assessed based on documentation,
  not tested. The `firebase-admin` package may have partial compatibility
  that was not verified.
- Vercel Hobby ToS interpretation is based on the current published terms.
  Vercel may update these terms.
- No provider was tested with actual code deployment. All assessments are
  based on documentation review.
- The Firestore REST API transaction semantics were assessed based on
  documentation, not tested.

---

**Stop for owner review. No implementation, migration, deployment, or
external resource creation has been performed.**
