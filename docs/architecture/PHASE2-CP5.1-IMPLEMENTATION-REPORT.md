# Deals on Wheels — Phase 2 CP5.1 Implementation Report

**Checkpoint:** Phase 2, CP5.1 — Stable Product Identity and Money Contracts  
**Mode:** Approved implementation checkpoint (implementation complete, ready for owner review)  
**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch:** `phase1/foundation`  
**Starting HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`  
**Current HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (unchanged — no commits)  
**Upstream:** `origin/phase1/foundation` (remote HEAD matches local HEAD)  
**Architecture audit:** `docs/architecture/PHASE2-CP5.1-PRODUCT-AND-MONEY-IMPLEMENTATION-PLAN.md` (SHA-256 `F95E41734EB5C23B1D33CFEF0F56079C44D8331C4596F887BB126242A6EFB0E2`)  
**Date:** 2026-11-10  
**Verdict:** PASS

---

## 1. Verified Git state

| Check | Result |
|---|---|
| Branch | `phase1/foundation` |
| Starting HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Current HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Upstream | `origin/phase1/foundation` |
| Remote branch HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Commits made during CP5.1 | None |
| Pushes / merges / deployments | None |

No commit, push, merge, or deploy was performed. The working tree HEAD is identical to the starting HEAD.

Pre-existing working-tree changes were preserved and not touched:
```text
 M docs/architecture/PHASE2-CP4-FIREBASE-PROJECT-SETUP.md
 M src/components/AuthModal.css
 M src/components/AuthModal.jsx
?? docs/architecture/PHASE2-CP4-FIREBASE-READINESS-REPORT.md
?? docs/architecture/PHASE2-CP4-RUNTIME-VERIFICATION-REPORT.md
?? docs/architecture/PHASE2-CP4.1-AUTH-UX-REPORT.md
?? docs/architecture/PHASE2-CP5-FIRESTORE-CART-READINESS-REPORT.md
?? src/components/AuthModal.test.jsx
```

No `.env` or `.env.local` file was read, modified, or printed.

---

## 2. Backup

A source-only backup was created before any edit, outside the repository, excluding `.git`, `node_modules`, `dist`, archives, and all environment files.

- Backup root: `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-cp5.1-backup-20261110-201532`
- Source files backed up: 208 files, 57,706,134 bytes
- ZIP archive: `DealsonWheels-source-backup.zip` (56,115,130 bytes)
- ZIP SHA-256: `2BF5950DAE76A245EB89045F26992A195F1A1D271EEA933F3B859C3EA5E71B41`
- `.env` / `.env.local` files in backup: none

---

## 3. Files created, modified, and deleted

### Created (new files)

| File | Purpose |
|---|---|
| `src/data/money.js` | PKR money utilities: creation/validation, exact integer add/multiply/sum, half-up rounding, `parsePKRDisplay`, `formatMoney`, `groupSouthAsian` |
| `src/data/money.test.js` | Tests for money contract (231 total suite contribution) |
| `src/data/cartLimits.js` | `MAX_QUANTITY_PER_ITEM = 99`, `splitQuantity`, `totalRequestedQuantity` |
| `src/data/cartMerge.js` | Pure guest-to-customer merge logic with conflict records and overflow preservation |
| `src/data/cartMerge.test.js` | Tests for merge/limit behavior |
| `src/data/catalog/products.js` | 77 canonical authored product records with stable IDs and PKR integer-paisa prices |
| `src/data/catalog/legacyProductIds.js` | 77 explicit legacy positional-ID → canonical-ID aliases |
| `src/data/catalog/productIdentity.test.js` | Tests for product ID inventory, uniqueness, aliases, repository resolution |

### Modified

| File | Change |
|---|---|
| `src/data/catalogRepository.js` | Exposes `resolveProductId`; `getProductDetail` resolves canonical/legacy IDs and returns `null` for unknown/cross-category IDs |
| `src/data/providers/catalog/staticProvider.js` | Reads authored product records; returns canonical IDs and `Money` prices; no positional ID generation, no hardcoded `$399.00` |
| `src/data/cars.jsx` | Adds `currency: 'PKR'` and `priceMinor` (integer paisa) to all 9 vehicle listings; legacy display strings retained |
| `src/data/providers/vehicle/staticProvider.js` | Adds `getVehicleListing` returning a copy with `price` normalized to a PKR Money object |
| `src/data/vehicleRepository.js` | Exposes `getVehicleListing` |
| `src/data/cartStorage.js` | Dual-key persistence: `cart:v2` canonical writes, legacy `cart` read-only, legacy item adaptation with `priceStatus`, all CP3 handoff functions preserved |
| `src/data/providers/cart/localStorageProvider.js` | Provider reads/writes `cart:v2` only; never touches legacy `cart` |
| `src/context/CartContext.jsx` | Canonical ID + Money writes on add-to-cart; quantity limit 99 with overflow preservation; `cartTotals` (Money subtotal/shipping/tax/total, completeness); legacy `$`/numeric prices preserved as unresolved; CP3 handoff logic unchanged |
| `src/components/CategoryGrid.jsx` | Renders prices through `formatMoney`; original price through `formatMoney` |
| `src/pages/ProductPage.jsx` | Resolves actual product via stable route ID; renders real PKR price/original price/discount; removes `$399.00`, `$499.00`, `Save 20%`, `$100` shipping copy; unknown ID → not-found |
| `src/pages/BuySellPage.jsx` | Price filter/sort use integer `priceMinor` instead of parsing display strings |
| `src/pages/BuySellProductPage.jsx` | Renders vehicle price via `formatMoney` from `priceMinor`/`currency` |
| `src/pages/CartPage.jsx` | Uses `cartTotals` Money; removes hardcoded 10% tax and `Rs$` output; shows subtotal/total; unresolved-item notice |
| `src/components/CartDrawer.jsx` | Uses `cartTotals` Money; removes `Rs$`; unresolved-item price display |
| `src/data/catalogRepository.test.js` | Updated to canonical IDs/Money; unknown-ID not-found tests |
| `src/data/vehicleRepository.test.js` | Pins all 9 `priceMinor` values; `getVehicleListing` Money tests |
| `src/data/cartStorage.test.js` | Updated for `cart:v2` round-trip, legacy read-only, unresolved preservation, CP3 handoff regression |
| `src/context/CartContext.test.jsx` | Updated for canonical Money writes, limit 99/overflow, unresolved exclusion from PKR subtotal, `cart:v2` persistence |
| `src/context/AuthContext.test.jsx` | Handoff assertions compare essential legacy fields (items enriched by CartContext) |
| `src/App.test.jsx` | Unknown product ID → not-found; legacy alias resolves to canonical product; no `$399.00` |

### Deleted

None.

---

## 4. Product ID inventory and uniqueness evidence

- **77 canonical parts products** authored in `src/data/catalog/products.js`.
- Every ID matches `^parts-[a-z0-9]+(?:-[a-z0-9]+)*$`, starts with `parts-`, uses only lowercase letters, digits, and hyphens (safe in URLs and Firestore document IDs).
- All 77 IDs are globally unique (verified by test: `new Set(ids).size === ids.length`).
- IDs are authored literals; they are never derived from array position, sort order, display name, image, or price at runtime. Reversing the authored array leaves every ID unchanged (verified by test).
- Each record carries: `id`, `categoryId`, `childId`, `name`, `description`, `image`, `currency: 'PKR'`, `originalPriceMinor`, `priceMinor`, `discountPercent`, `rating`, `reviewCount`.
- No factual product descriptions, specifications, stock quantities, or prices were invented; existing generated values were preserved exactly, and ambiguous fallback names were retained as authored records.

### Per-child-category product count (matches previous rendered output)

| Parent | Child | Count |
|---|---|---:|
| exterior | wheels | 6 |
| exterior | bumpers | 6 |
| exterior | headlights | 6 |
| exterior | taillights | 6 |
| exterior | wraps | 6 |
| exterior | spoilers | 6 |
| interior | seats | 6 |
| interior | steering | 5 |
| interior | lighting | 6 |
| interior | mats | 5 |
| tech | audio | 5 |
| tech | screens | 5 |
| tech | dashcams | 4 |
| tech | tuning | 5 |
| **Total** | | **77** |

Vehicle IDs remain `"1"`–`"9"` (unchanged, exact-match lookup preserved).

---

## 5. Legacy alias mapping summary

- **77 legacy positional aliases** (`<childId>-product-<index>`) mapped to canonical IDs in `src/data/catalog/legacyProductIds.js`.
- Alias coverage exactly equals the set the old generator would have produced (verified by test).
- Every alias target is a canonical product in the same child category (verified by test).
- No canonical ID equals a legacy alias; no duplicate canonical IDs (verified by test).
- Aliases are scoped by category/child: `wheels-product-0` resolves under `exterior/wheels` but not under `interior/seats` (verified by test).
- Unknown legacy IDs are never silently mapped to an unrelated product; they resolve to `null` and render the not-found state.

---

## 6. Money contract and conversion/rounding rules

### Canonical shape

```js
{ currency: 'PKR', amountMinor: <non-negative safe integer paisa> }
```

- `PKR` is the only supported currency (D1). `$` values are never converted to PKR.
- PKR exponent is 2 (100 paisa = 1 rupee). No floating-point arithmetic is used for persisted monetary values or cart totals.
- Negative, fractional, `NaN`, `Infinity`, and unsafe-integer amounts are rejected.
- Money is never stored as a formatted string; formatting happens only at the UI boundary via `formatMoney`.

### Conversion rules (source → paisa)

| Source | Value | Paisa |
|---|---|---:|
| Parts seed 1 | Rs 399.99 / 25% off | 39,999 / 29,999 |
| Parts seed 2 | Rs 599.99 / 15% off | 59,999 / 50,999 |
| Parts seed 3 | Rs 299.99 / 30% off | 29,999 / 20,999 |
| Parts seed 4 | Rs 799.99 / 20% off | 79,999 / 63,999 |
| Parts seed 5 | Rs 449.99 / 10% off | 44,999 / 40,499 |
| Parts seed 6 | Rs 649.99 / 18% off | 64,999 / 53,299 |
| Vehicle 1 | Rs 32,20,000 | 322,000,000 |
| Vehicle 2 | Rs 63,84,000 | 638,400,000 |
| Vehicle 3 | Rs 42,56,000 | 425,600,000 |
| Vehicle 4 | Rs 35,56,000 | 355,600,000 |
| Vehicle 5 | Rs 65,80,000 | 658,000,000 |
| Vehicle 6 | Rs 72,80,000 | 728,000,000 |
| Vehicle 7 | Rs 1,26,00,000 | 1,260,000,000 |
| Vehicle 8 | Rs 1,87,60,000 | 1,876,000,000 |
| Vehicle 9 | Rs 68,88,000 | 688,800,000 |

### Rounding policy

- Half-up to the nearest paisa for positive amounts, implemented with integer arithmetic: `floor((numerator + floor(denominator/2)) / denominator)`.
- Discounted unit price: `roundHalfUp(originalPriceMinor * (100 - discountPercent), 100)`, rounded once before persisting as a cart snapshot.
- Line total: `unitPrice.amountMinor * quantity` (exact integer multiplication).
- Subtotal: sum of exact line totals. Tax/shipping are zero-valued placeholders (no invented policy).
- All values verified below `Number.MAX_SAFE_INTEGER`.

### Formatting

- `formatMoney` outputs `Rs ` + South Asian grouping, e.g. `Rs 299.99`, `Rs 32,20,000`, `Rs 1,26,00,000`.
- Non-zero paisa always renders two digits; whole rupees omit the fractional part.
- Malformed mixed-currency output (`Rs$`) and the misleading USD placeholder price (`$399.00`, `$499.00`) are removed.

### Values not converted (deliberately preserved as unresolved)

- `$399.00`, `$499.00` (USD detail placeholders — replaced by authored PKR product data).
- `$100` shipping copy (no approved PKR threshold — neutralized).
- Legacy cart `$`-priced, numeric, and malformed entries (preserved as unresolved legacy snapshots, excluded from PKR totals).

---

## 7. Legacy cart handling and unresolved-entry behavior

### Design (dual-key, read-legacy, write-v2)

- `localStorage['cart']` (legacy v1) is **never written, cleared, or truncated** by CP5.1.
- `localStorage['cart:v2']` is the canonical cart; new writes go there only.
- `localStorage['cart:handoff']` (CP3 guest handoff) is unchanged; all CP3 UID-binding, recovery restrictions, and identity-isolation protections remain intact.
- Loading never mutates storage. The first cart mutation after a legacy cart is present writes the adapted items to `cart:v2`; the legacy `cart` remains byte-for-byte recoverable.

### Price statuses on legacy items

| `priceStatus` | Meaning | Example |
|---|---|---|
| `resolved` | Valid PKR price converted to integer paisa | `Rs299.99` |
| `unsupported-currency` | Non-PKR symbol (e.g. `$`); preserved, not converted | `$1,200.50` |
| `ambiguous-currency` | Bare number, no currency signal; preserved, not treated as PKR | `399.99` |
| `invalid` | Malformed prefix/grouping/fraction; preserved | `Rs$1,200.50` |
| `missing` | No price field | — |

### Cart totals

- Only `resolved` lines contribute to the PKR subtotal (exact integer paisa).
- Unresolved lines are preserved, displayed with their original `legacyPrice`, excluded from the PKR subtotal, and flagged with a visible review notice.
- `cartTotals.complete` is `false` when unresolved lines exist (prevents checkout in a future phase).
- No item is silently dropped, converted, or merged.
- Quantity normalization (positive integer ≥ 1) is preserved; duplicate legacy IDs are not silently merged on read.

---

## 8. Quantity-limit behavior

- `MAX_QUANTITY_PER_ITEM = 99` (a cart limit, not a stock guarantee).
- Add-to-cart and update-quantity cap the allowed quantity at 99 and preserve any overflow as `overflowQuantity` on the line (never silently discarded).
- The UI/cart keeps the allowed quantity; the overflow is available for explicit resolution.
- No authoritative inventory exists in CP5.1, so D14 server-side stock validation remains dormant; no stock is invented from placeholder data.
- Pure merge logic (`cartMerge.js`) produces explicit conflict records for quantity-limit and (when stock is supplied) insufficient-stock cases, with `requestedQuantity`, `allowedQuantity`, and `overflowQuantity` for the CP5.2 visible merge summary. Inputs are never mutated.

---

## 9. Product detail and unknown-route behavior

- `getProductDetail(type, childId, productId)` resolves the actual product for canonical IDs and explicit legacy aliases, scoped to the requested child category.
- `ProductPage` renders the resolved product's real name, image, PKR price, original price, and discount within the existing layout (no visual redesign).
- Unknown, malformed, or cross-category product IDs return `null`; `ProductPage` renders the existing "Product not found" state.
- One product's details cannot appear for another product's URL (repository-level scoping verified by test).
- Legacy alias URLs (e.g. `/category/exterior/wheels/wheels-product-0`) resolve to the same product as the canonical ID (verified by test).
- The previous behavior ("any productId under a valid child renders the same `$399.00` placeholder") is removed.

---

## 10. Tests, build, and lint results

| Gate | Result |
|---|---|
| Unit tests | **231 passing** across 14 test files (baseline was 160) |
| Production build (`npm run build`) | **Successful** |
| Lint (`npm run lint`) | **33 errors / 2 warnings** — identical to the established baseline; no new lint errors introduced |

### Test coverage added/updated

- **Money:** PKR creation/validation, exact integer add/multiply/sum, half-up rounding, `parsePKRDisplay` (accepts `Rs299.99`, `Rs 32,20,000`; rejects `$`, `Rs$`, bare numbers, malformed grouping), `formatMoney` golden strings, South Asian grouping.
- **Product identity:** 77 IDs explicit/unique/format-valid, order-independence, repository lookup, legacy alias resolution only when explicitly mapped, unknown IDs → null/not-found.
- **Repository:** canonical products with Money prices, detail resolves canonical + legacy alias, unknown/cross-category → null, vehicle `priceMinor` pinned, exact vehicle ID lookup preserved (`1` works; `01`, `1abc`, `999` fail).
- **Cart:** `cart:v2` round-trip, legacy `cart` read-only (never written), `Rs` conversion, `$`/numeric/malformed preservation, unknown-ID preservation, quantity limit 99, overflow preservation, subtotal correctness, no invented tax/shipping, CP3 handoff regression (UID binding, recovery restrictions, no overwrite of foreign UID, verified-migration clear guard).
- **Merge:** disjoint/overlapping carts, limit overflow with preserved overflow, stock shortage conflict, unresolved-item preservation, input immutability, idempotency.
- **UI:** canonical detail route renders selected product and PKR price, legacy alias resolves to same product, unknown product route → not-found, vehicle routes preserve current prices, cart route renders with empty/resolved/unresolved carts.

---

## 11. Comparison with starting baseline

| Metric | Baseline (CP5.0) | After CP5.1 | Change |
|---|---|---|---|
| Tests passing | 160 | 231 | +71 (new CP5.1 coverage; existing tests updated to new contracts) |
| Build | Successful | Successful | Unchanged |
| Lint | 33 errors / 2 warnings | 33 errors / 2 warnings | Identical to baseline |
| HEAD | `ea2f4b...40a2b3` | `ea2f4b...40a2b3` | Unchanged (no commits) |

The remaining 33 lint errors / 2 warnings are pre-existing patterns unrelated to CP5.1 (unused `motion` imports, unused image imports, unused props, react-refresh export constraints, etc.) and were present before CP5.1. No new lint errors were introduced.

---

## 12. Unresolved data and implementation limitations (carried forward)

These are intentional out-of-scope or owner-decision items for CP5.2+; they do not block CP5.1:

1. **Per-item quantity limit numeric value:** `MAX_QUANTITY_PER_ITEM` is implemented as `99` per the owner-approved decision. If a different value is intended, it is a single named constant.
2. **Tax policy:** No tax is calculated. The prior hardcoded 10% was removed; no replacement policy is invented.
3. **Shipping policy:** No shipping cost is calculated; "Free" is shown as before. No PKR threshold is invented.
4. **Legacy USD cart items:** Preserved as unresolved and excluded from PKR totals. Converting them would require an approved USD→PKR rate or a legacy-only USD display policy, neither of which is in the approved decisions.
5. **Product detail / unknown URL behavior:** Implemented per approved decisions (actual product; not-found for unknown IDs).
6. **Display style:** Both `Rs 299.99` (parts) and `Rs 32,20,000` (vehicle, South Asian grouping) are preserved; unification deferred to a design decision.
7. **Trade target card:** `TradePage` still hardcodes Toyota Raize / `Rs 63,84,000` and ignores `/trade/:id` (pre-existing placeholder; deferred to trade-flow redesign).
8. **Review content:** Product detail retains existing placeholder review content (deferred to avoid scope creep).
9. **Inventory authority:** No authoritative inventory exists; `stockCount: 12` is treated as placeholder data, not stock. D14 server-side stock validation remains dormant for CP5.2.
10. **Firestore, Security Rules, Cloud Functions, guest-claim tokens:** Not implemented in CP5.1 (reserved for CP5.2–CP5.4). The data shape and merge contract are prepared for them.

---

## 13. Git status and commit confirmation

Final `git status --porcelain=v1` shows only the intended CP5.1 source/test/doc changes plus the pre-existing CP4/CP4.1/CP5.0 working-tree changes. `dist/` is a build artifact and is not tracked.

- **Commits:** None made.
- **Pushes:** None.
- **Merges:** None.
- **Deployments:** None.

HEAD remains `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` on `phase1/foundation`.

---

## 14. Verdict

**PASS**

CP5.1 is fully implemented within the approved scope: stable product IDs for all 77 parts products, the PKR integer-paisa money contract, repository/UI/cart updates, legacy-cart compatibility without deleting or converting data, the 99-unit quantity limit with overflow preservation, and comprehensive test coverage. Tests (231), production build, and lint (33 errors / 2 warnings, matching baseline) all pass. No commits, pushes, merges, or deployments were performed. CP5.2+ work (Firestore, Security Rules, Cloud Functions, guest-claim migration) remains untouched.

Stopping for owner review. Do not begin CP5.2.
