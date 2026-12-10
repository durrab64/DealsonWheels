# PHASE2-CP8 — Catalog & Product Discovery Experience

**Checkpoint:** CP8
**Branch:** `phase1/foundation`
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`
**Date:** 2026-11-29
**Status:** Implementation complete, verified, uncommitted, stopped for owner review.

No Firebase deployment, no Hosting deployment, no commits, no pushes, no `main`
changes and no production Firestore writes were performed.

---

## 1. Existing functionality inspected

- **ChildCategoryPage.jsx**: Product listing with grid/list view, sort dropdown
  (featured, name A-Z, name Z-A). No price sorting existed.
- **ProductPage.jsx**: Product detail with stable ID lookup, not-found handling,
  add-to-cart. Already functional.
- **Navbar.jsx**: Search input that searches categories by name/description.
  Already functional. No "My Orders" link in desktop nav.
- **Catalog repository**: `getGeneratedProducts`, `getProductDetail`, `resolveProductId`.
  Already functional with stable product IDs.
- **Cart integration**: `addToCart` from CartContext. Already functional.

---

## 2. Gaps discovered

1. **No price sorting**: ChildCategoryPage only sorted by name, not by price.
   Products have `price` (Money object with `amountMinor`) but sorting
   didn't use it.
2. **No desktop navigation to Orders**: Navbar desktop nav had no link to
   `/orders` (order history). Only mobile menu had it.

---

## 3. Features implemented

### Price sorting in ChildCategoryPage
Added two new sort options:
- `price-asc`: Price: Low to High (sorts by `price.amountMinor` ascending)
- `price-desc`: Price: High to Low (sorts by `price.amountMinor` descending)

Uses actual numeric monetary values (integer paisa), not formatted strings.

### Desktop navigation to Orders
Added "Orders" link in desktop navigation bar, next to the Cart button.
Allows desktop users to navigate to their order history.

**Files changed:**
- `src/pages/ChildCategoryPage.jsx` — added price sort options and logic
- `src/components/Navbar.jsx` — added desktop "Orders" link

---

## 4. Verification

### Non-emulator suite (emulators stopped)
```
Test Files  25 passed (25)
Tests       342 passed | 98 skipped (440)
```

### Emulator suites (together, `--no-file-parallelism`)
```
Test Files  6 passed (6)
Tests       101 passed (101)
```

### Build (production)
```
✓ built in 13.73s
```

### Lint
```
✖ 35 problems (33 errors, 2 warnings)
```
At baseline (33 errors / 2 warnings).

### Client bundle scan
```
NO_ADMIN_OR_SECRET_STRINGS_IN_CLIENT_BUNDLE
```

---

## 5. Existing functionality verified

- **Product search**: Already implemented in Navbar (case-insensitive, searches
  category names and descriptions)
- **Category filtering**: Products filtered by `categoryId` and `childId` from
  canonical catalog
- **Sorting**: Name A-Z, Name Z-A (existing) + Price Low-High, Price High-Low (new)
- **Product cards**: Correct name, image, price (PKR), navigation, add-to-cart
- **Product details**: Stable ID lookup, correct data, not-found handling
- **Cart integration**: Add-to-cart works, cart persists, correct identity
- **Public browsing**: No anonymous auth created during browsing
- **Responsive layout**: Grid/list view toggle, responsive grid

---

## 6. Remaining limitations

| Gap | Classification |
|-----|---------------|
| Product-level search (individual products, not just categories) | UX improvement |
| Search by brand/product attributes | UX improvement |
| No-results state for search | UX improvement |
| Product image fallback | UX improvement (already has basic fallback) |
| Customer order cancellation | Deferred product feature |
| Return/refund policy | Unresolved business decision |
| Shipping/delivery charges | Unresolved business decision |
| Tax calculation | Unresolved business decision |
| Delivery timeframes | Unresolved business decision |
| Inventory/stock tracking | Technical defect (no authoritative source) |
| Admin UI pagination/search | Deferred product feature |
| App Check enforcement | Infrastructure limitation |
| Rate limiting | Infrastructure limitation |
| Monitoring/alerting | Infrastructure limitation |

---

## 7. Verdict

**READY WITH DOCUMENTED LIMITATIONS**

Price sorting added to ChildCategoryPage (low-to-high and high-to-low using
integer paisa values). Desktop "Orders" navigation link added to Navbar.
Existing search, filtering, product details, and cart integration verified.
All 342 non-emulator tests pass, 101 emulator tests pass. Build succeeds.
Bundle clean. Lint at baseline.

Stopped for owner review. No commit, push, or deployment performed.
