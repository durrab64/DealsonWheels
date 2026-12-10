# PHASE2-CP11 — Admin Catalog Management

**Checkpoint:** CP11
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-29
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed.

---

## 1. Architecture assessment

The existing customer catalog is based on static canonical product data in
`src/data/catalog/products.js`. There is no Firestore product collection.

### Decision: Admin foundation with Firestore-backed products

- Created `products` collection in Firestore rules (public read, admin write)
- Created AdminCatalogPage for CRUD operations on Firestore products
- Did NOT migrate static products to Firestore
- Did NOT introduce a hybrid static/Firestore catalog
- Admin-managed products are separate from static catalog products
- Customer-facing catalog continues to use static products

This is the smallest compatible implementation. The admin foundation is
ready; customer-facing integration with managed products is a future step.

---

## 2. Admin functionality implemented

### AdminCatalogPage (`/admin/catalog`)
- Product listing with ID, name, category, price
- Add product form with validation
- Edit product (pre-fills form)
- Delete product with confirmation dialog
- Loading, empty, error states
- Non-admin access denial

### Validation
- Product ID required
- Product name required
- Price must be non-negative integer (paisa)
- Category must be valid (exterior, interior, tech)
- Child category must be valid for selected category
- Duplicate ID rejection

### Image management
- Image URL field (text input)
- No Firebase Storage (not enabled, zero-cost policy)
- Fallback: null if no image provided

---

## 3. Firestore security rules

Added `products/{productId}` rules:
- **Read**: Public (anyone can read)
- **Create/Update/Delete**: Admin only (server-verified custom claim)

Updated existing "Default deny" test to reflect products are now publicly
readable.

---

## 4. Files changed

### New files
- `src/pages/AdminCatalogPage.jsx` — Admin catalog management page
- `src/pages/AdminCatalogPage.css` — Admin catalog styles
- `src/data/productRules.test.js` — 9 Firestore rules tests for products

### Modified files
- `firestore.rules` — Added products collection rules
- `src/App.jsx` — Added `/admin/catalog` route
- `src/data/firestore.rules.test.js` — Updated default-deny test for products

---

## 5. Tests

### Product rules tests (9 tests, all passing)
- Anyone can read products
- Authenticated user can read products
- Unauthenticated cannot create product
- Non-admin cannot create product
- Non-admin cannot update product
- Non-admin cannot delete product
- Admin can create product
- Admin can update product
- Admin can delete product

---

## 6. Verification

### Emulator suites (together, `--no-file-parallelism`)
```
Test Files  7 passed (7)
Tests       110 passed (110)
```

### Non-emulator suite (emulators stopped)
```
Test Files  25 passed (25)
Tests       357 passed | 107 skipped (464)
```

### Build (production)
```
✓ built in 12.15s
```

### Lint
```
✖ 34 problems (32 errors, 2 warnings)
```
At baseline (32 errors / 2 warnings).

### Client bundle scan
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

---

## 7. Remaining limitations

| Gap | Classification |
|-----|---------------|
| Customer-facing integration with managed products | Deferred product feature |
| Firebase Storage uploads (not enabled, zero-cost) | Infrastructure limitation |
| Product image fallback | UX improvement |
| Admin UI pagination/search | Deferred product feature |
| Customer order cancellation | Deferred product feature |
| Return/refund policy | Unresolved business decision |
| Shipping/delivery charges | Unresolved business decision |
| Tax calculation | Unresolved business decision |
| Delivery timeframes | Unresolved business decision |
| Inventory/stock tracking | Technical defect (no authoritative source) |
| App Check enforcement | Infrastructure limitation |
| Rate limiting | Infrastructure limitation |
| Monitoring/alerting | Infrastructure limitation |

---

## 8. Verdict

**READY WITH DOCUMENTED LIMITATIONS**

Admin catalog management foundation implemented with Firestore-backed products.
Security rules enforce admin-only writes with public reads. 9 new emulator
tests pass. All 110 emulator tests pass, 357 non-emulator tests pass. Build
succeeds. Bundle clean. Lint at baseline.

Stopped for owner review. No commit, push, or deployment performed.
