# PHASE2-CP12 — Customer Catalog Integration

**Checkpoint:** CP12
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-12-10
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed.

---

## 1. Git baseline

- Branch: `phase1/foundation`
- HEAD: `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (unchanged)
- Working tree: 213+ modified/untracked files (all CP4–CP11 work preserved)

---

## 2. Backup

Source-only backup created outside the repository, excluding `.git`,
`node_modules`, `dist`, archives and environment files.

---

## 3. Architecture assessment

- Static catalog: `src/data/catalog/products.js` → `staticProvider` →
  `catalogRepository` (synchronous).
- Firestore admin catalog (CP11): `products` collection, `AdminCatalogPage`,
  public reads, admin-only writes.
- Cart entries identify products by stable string ID and store a Money
  `unitPrice`, so any normalized summary with `id`, `name` and a PKR Money
  price is cart-compatible.
- Order creation (Cloud Function) resolves prices from the server-side static
  catalog (`functions/src/catalog.js`) only.

---

## 4. Final integration design

Flat merge, static-first, at the page level:

1. Static catalog stays synchronous and authoritative.
2. Managed products are loaded once per session through
   `managedProvider` (module-level promise cache) and exposed by the
   `useManagedProducts` hook.
3. Static IDs always win: managed products colliding with a static ID are
   dropped before rendering.
4. A Firestore failure yields an empty managed list plus an error signal;
   the static catalog is never hidden or replaced.
5. No second repository was introduced: the managed provider conforms to the
   customer summary shape produced by the existing static provider.

---

## 5. Product normalization schema

`normalizeManagedProduct(docId, data)` returns (or null when invalid):

- `id` (Firestore doc ID), `categoryId`, `childId`, `name`, `description`,
  `image`, `currency: 'PKR'`, `originalPriceMinor`, `priceMinor`,
  `discountPercent: 0`, `rating: null`, `reviewCount: null`, `managed: true`.

Documents are rejected when: ID missing, name blank, category/child missing,
price not a non-negative safe integer, currency not PKR.

No brand, stock, popularity or sales data is fabricated; rating/reviewCount
are explicitly null for managed products.

---

## 6. Product ID collision policy

- Managed IDs that collide with static IDs are filtered out in
  `useManagedProducts` before they can be rendered.
- `AdminCatalogPage` rejects creation of a managed product whose ID exists in
  the static catalog.
- The static catalog and its routes are never renamed or shadowed.

---

## 7. Repository and data-access changes

- New: `src/data/providers/catalog/managedProvider.js`
  (`normalizeManagedProduct`, `getManagedProducts` with session cache,
  `invalidateManagedProductsCache`, `getManagedProductById`,
  `toCustomerSummary`).
- New: `src/hooks/useManagedProducts.js` (loading/error state + collision
  filtering).
- `src/data/productSearch.js` accepts `{ limit, managedProducts }` and
  de-duplicates by ID across sources.

---

## 8. Customer browsing integration

`ChildCategoryPage` merges static products for the child category with
managed products for the same `categoryId`/`childId`, normalized through
`toCustomerSummary`. Existing sorting (including integer-paisa price sort),
grid/list view and empty states are preserved. A non-blocking notice is shown
when Firestore products could not be loaded.

---

## 9. Search and sorting integration

- `searchProducts(query, { managedProducts })` searches both sources.
- Matching: name, description, category ID, child ID, category title, child
  name/description; case-insensitive; trimmed.
- Static results first, managed results appended, duplicate IDs skipped.
- Result limit applies across both sources.

---

## 10. Product detail integration

`ProductPage` resolves the static product first (unchanged behavior). If the
static catalog has no record, it looks up the managed product list (already
loaded) and renders a managed detail view with the same route structure
(`/category/:type/:childId/:productId`). Invalid/missing IDs keep the existing
"Product not found" state. Static URLs are untouched.

---

## 11. Cart compatibility

No cart code changes were required:

- Managed summaries carry stable IDs, names, images and PKR Money prices,
  satisfying the existing `addToCart` contract.
- UID isolation, guest persistence, lazy anonymous auth, migration and
  quantity rules are unchanged.
- A deleted managed product leaves existing cart entries untouched (the cart
  stores its own snapshot); it is not silently discarded.

---

## 12. Checkout and historical order verification

- Order snapshots are created server-side and remain immutable; editing or
  deleting a managed product cannot change existing orders.
- **Documented limitation:** `createOrder` resolves prices from the
  server-side static catalog. A managed-only product added to the cart would
  be rejected at checkout with `unknown-product` until the server catalog
  knows it. Fixing this requires deploying updated Functions, which requires
  Blaze and is prohibited. The emulator-supported path (static products) is
  fully tested; managed-product checkout is a documented production
  limitation.

---

## 13. Firestore rules changes

`products/{productId}`:

- `read`: public.
- `create/update`: admin claim required, plus validation: name string
  1–200 chars, `priceMinor` integer ≥ 0, currency PKR, category in
  `['exterior','interior','tech']`, childId string.
- `delete`: admin claim required.

All cart, order and migration rules are unchanged.

---

## 14. Changed files

New:

- `src/data/providers/catalog/managedProvider.js`
- `src/data/providers/catalog/managedProvider.test.js`
- `src/hooks/useManagedProducts.js`
- `src/hooks/useManagedProducts.test.jsx`

Modified:

- `src/data/productSearch.js`
- `src/data/productSearch.test.js`
- `src/pages/ChildCategoryPage.jsx`
- `src/pages/ProductPage.jsx`
- `src/components/Navbar.jsx`
- `src/pages/AdminCatalogPage.jsx`
- `firestore.rules`
- `src/data/productRules.test.js`

---

## 15. Automated tests added

- `managedProvider.test.js` (15): normalization of valid/invalid documents,
  optional field defaults, Money summary shape, cached reads, failure
  non-caching, lookup by ID.
- `useManagedProducts.test.jsx` (4): loading → loaded, static collision
  filtering, Firestore error exposure, rejected provider.
- `productSearch.test.js` (+7): managed matching by name/category, no
  unmatched leakage, ID uniqueness on collision, navigation info, combined
  limit, empty managed list.
- `productRules.test.js` (+5): malformed admin writes rejected (empty name,
  negative price, string price, non-PKR, invalid category).

---

## 16. Emulator security results

```
Test Files  7 passed (7)
Tests       115 passed (115)
```

## 17. Non-emulator results

```
Test Files  31 passed (31)
Tests       383 passed | 112 skipped (495)
```

Skipped tests are emulator-dependent and are not counted as passed.

## 18. Build results

- Production: `✓ built in 15.01s`
- Staging: `✓ built in 11.65s`

## 19. Lint and bundle scan

- Lint: 32 errors / 2 warnings (unchanged baseline from CP10/CP11).
- Bundle scan: `NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE`.

---

## 20. Remaining limitations

| Gap | Classification |
|-----|---------------|
| Managed-product checkout (server catalog lacks managed IDs) | Infrastructure limitation (Functions deployment needs Blaze) |
| Firebase Storage image uploads | Infrastructure limitation |
| Product image fallback for broken URLs | UX improvement |
| Admin catalog pagination/search | Deferred product feature |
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

## 21. Verdict

**READY WITH DOCUMENTED LIMITATIONS**

Managed Firestore products are integrated into customer browsing, search and
product detail with static-first collision safety and offline fallback. All
existing static behavior, security rules and order integrity are preserved.
115 emulator tests and 383 non-emulator tests pass; both builds succeed; lint
is at baseline and the bundle is clean. Managed-product checkout remains
blocked by the Functions/Blaze limitation.
