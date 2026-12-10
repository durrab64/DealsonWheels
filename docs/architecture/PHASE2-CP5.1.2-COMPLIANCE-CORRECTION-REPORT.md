# Deals on Wheels — Phase 2 CP5.1.2 Compliance Correction Report

**Checkpoint:** Phase 2, CP5.1.2  
**Mode:** Approved, narrowly scoped implementation correction  
**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch:** `phase1/foundation`  
**Starting HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`  
**Current HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (unchanged — no commits)  
**Date:** 2026-11-11  
**Verdict:** PASS

---

## 1. Verified Git state

| Check | Result |
|---|---|
| Branch | `phase1/foundation` |
| Starting HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Current HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Commits made during CP5.1.2 | None |
| Pushes / merges / deployments | None |

No commit, push, merge, or deploy was performed. HEAD is identical to the starting HEAD.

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

- Backup root: `C:\Users\durra\AppData\Local\Temp\opencode\DealsonWheels-cp5.1.2-backup-20261110-223107`
- Source files backed up: 218 files, 57,825,822 bytes
- ZIP archive: `DealsonWheels-source-backup.zip` (56,147,211 bytes)
- ZIP SHA-256: `610B35B5AD227101AAAF2F947E68B10F988EF6805D5E88B1E34D78E0398F0C1A`
- `.env` / `.env.local` files in backup: none

---

## 3. Exact files created, modified, and deleted

### Created (new files)

None in CP5.1.2 (all new files were created in CP5.1).

### Modified

| File | Change |
|---|---|
| `src/pages/CartPage.jsx` | Removed `Shipping: Free` row from order summary; added overflow quantity notice after Total; quantity display shows overflow amount; subtotal and total remain |
| `src/components/CartDrawer.jsx` | Removed `Shipping: Free` row from footer; added overflow quantity notice after Total; quantity display shows overflow amount |
| `src/pages/ProductPage.jsx` | Removed `Free Shipping` heading card and "Free standard shipping on eligible orders" copy from the shipping tab |
| `src/pages/BuySellPage.jsx` | Vehicle prices now route through canonical `formatMoney({ currency: car.currency \|\| 'PKR', amountMinor: car.priceMinor })`; added `formatMoney` import |
| `src/pages/TradePage.jsx` | Hardcoded `Rs 63,84,000` replaced with `formatMoney({ currency: 'PKR', amountMinor: 638400000 })`; added `formatMoney` import |
| `src/context/CartContext.jsx` | `cartTotals` now exposes `totalOverflowQuantity`; uses `cartItems` (not ref) inside `useMemo` to satisfy lint |
| `src/App.test.jsx` | Added CP5.1.2 compliance tests: no free-shipping promises, no shipping/tax rows, canonical PKR formatting on BuySellPage and TradePage |

### Deleted

None.

---

## 4. Shipping/tax claims removed

### CartPage.jsx
- Removed the `<div className="cart-summary-row">` containing `<span>Shipping</span>` and `<span className="text-green-400">Free</span>` (previously lines 113–116).
- Order summary now shows only: Subtotal, Total, and optional unresolved-item notice.

### CartDrawer.jsx
- Removed the `<div className="flex items-center justify-between text-gray-400">` containing `<span>Shipping</span>` and `<span className="text-green-400">Free</span>` (previously lines 148–151).
- Footer now shows only: Subtotal, Total, and optional overflow/unresolved notices.

### ProductPage.jsx
- Removed the entire "Free Shipping" `motion.div` card from the shipping tab (previously lines 283–296), which contained:
  - `<h3 className="shipping-title">Free Shipping</h3>`
  - `<p className="shipping-text">Free standard shipping on eligible orders. Expedited shipping available at checkout.</p>`
- The shipping tab now contains only Delivery Time and Return Policy cards.

### Search for remaining claims
A full source search for `free shipping`, `free standard shipping`, `shipping threshold`, `toFixed`, `toLocaleString`, `parseFloat` (money parsing), `Rs$`, and `$` currency symbols in production code found no remaining unsupported shipping promises, tax rows, or invented delivery promises. The two remaining `toFixed`/`toLocaleString`/`parseFloat` matches are in test files only (`inventory.test.js`, `CartContext.test.jsx`), not production code.

---

## 5. Quantity overflow UI and persistence

### Overflow data model
- `src/data/cartLimits.js`: `MAX_QUANTITY_PER_ITEM = 99`; `splitQuantity()` returns `{ quantity, overflowQuantity }`.
- `src/context/CartContext.jsx`: `addToCart` and `updateQuantity` both call `splitQuantity`; `overflowQuantity` is written onto each cart line and persisted to `cart:v2`.
- `cartTotals.totalOverflowQuantity`: sums all line-level `overflowQuantity` values, exposed through the cart context.

### Overflow UI
- `CartPage.jsx`: Quantity display shows `{item.quantity}{item.overflowQuantity > 0 ? ` (+${item.overflowQuantity} awaiting resolution)` : ''}`. After the Total row, an amber notice shows `{cartTotals.totalOverflowQuantity} unit(s) exceed the per-item limit and await resolution.` when overflow > 0.
- `CartDrawer.jsx`: Quantity display shows `{item.quantity}{item.overflowQuantity > 0 ? `+${item.overflowQuantity} awaiting` : ''}`. After the Total row, an amber overflow notice is shown.

### Persistence and reload
- `overflowQuantity` is part of each cart line object and is written to `cart:v2` by `commitCart` → `saveCartItems`.
- On reload, `loadCartItems` spreads each v2 item, preserving `overflowQuantity`.
- Verified by test: "overflow survives persistence and reload" — after unmount/remount, `quantity: 99`, `overflowQuantity: 51`, and `totalOverflowQuantity: 51` are all preserved.

### Update behavior
- `updateQuantity(productId, 10)` sets `quantity: 10`, `overflowQuantity: 0` (the new requested quantity of 10 is below the limit, so no overflow).
- Incrementing from 99 to 100 via `addToCart` produces `quantity: 99`, `overflowQuantity: 1`.
- No extra cart lines are created; no per-line limit is exceeded.

---

## 6. PKR formatting audit

| Surface | File | Line | Implementation |
|---|---|---|---|
| Parts cards (grid) | `src/components/CategoryGrid.jsx` | 63 | `formatMoney(item.price)` |
| Parts cards — original | `src/components/CategoryGrid.jsx` | 92 | `formatMoney(item.originalPrice)` |
| Parts cards (list) | `src/components/CategoryGrid.jsx` | 199, 202 | `formatMoney(item.price)` / `formatMoney(item.originalPrice)` |
| Product detail price | `src/pages/ProductPage.jsx` | 173 | `formatMoney(product.price)` |
| Product detail original | `src/pages/ProductPage.jsx` | 184 | `formatMoney(product.originalPrice)` |
| Vehicle detail price | `src/pages/BuySellProductPage.jsx` | 191 | `formatMoney({ currency: product.currency \|\| 'PKR', amountMinor: product.priceMinor })` |
| Vehicle list price | `src/pages/BuySellPage.jsx` | 286 | `formatMoney({ currency: car.currency \|\| 'PKR', amountMinor: car.priceMinor })` |
| Trade target price | `src/pages/TradePage.jsx` | 169 | `formatMoney({ currency: 'PKR', amountMinor: 638400000 })` |
| Cart item price | `src/pages/CartPage.jsx` | 92–94 | `formatMoney(item.unitPrice)` when resolved |
| Cart subtotal/total | `src/pages/CartPage.jsx` | 111, 115 | `formatMoney(subtotal)` / `formatMoney(total)` |
| Cart drawer item | `src/components/CartDrawer.jsx` | 104 | `formatMoney(item.unitPrice)` when resolved |
| Cart drawer subtotal/total | `src/components/CartDrawer.jsx` | 145, 150 | `formatMoney(cartTotals.subtotal)` / `formatMoney(cartTotals.total)` |

No production code uses `toFixed()`, `toLocaleString()`, `parseFloat` for money, or `Rs$` concatenation. The single canonical implementation is `src/data/money.js` `formatMoney()` (lines 241–247) with `groupSouthAsian()` (lines 215–233).

---

## 7. Tests, build, and lint results

| Gate | Result |
|---|---|
| Unit tests | **239 passing** across 14 test files (baseline CP5.1 was 231) |
| Production build | **Successful** |
| Lint | **33 errors / 2 warnings** — identical to established baseline; no new errors |

### New/updated test coverage (CP5.1.2)

**App.test.jsx** — CP5.1.2 compliance:
- Product page does not advertise free shipping
- Cart page shows subtotal only, no shipping or tax rows
- BuySellPage uses canonical PKR formatting (`Rs 32,20,000`)
- TradePage uses canonical PKR formatting (`Rs 63,84,000`)

**CartContext.test.jsx** — overflow:
- `cartTotals.totalOverflowQuantity` exposed correctly
- Overflow survives persistence and reload (v2 round-trip + remount)
- Updating allowed quantity correctly computes overflow (no silent erase)
- Incrementing from limit pushes overflow correctly

### Existing tests preserved
- All 231 CP5.1 tests continue to pass (product identity, money, cart, merge, vehicle, repository)
- All CP3 guest handoff security regression tests pass (UID binding, foreign UID isolation, explicit recovery, verified-migration-only clearing)

---

## 8. Remaining exceptions or limitations

| Item | Explanation |
|---|---|
| Lint baseline | 33 errors / 2 warnings are pre-existing patterns unrelated to CP5.1.2 (unused `motion` imports, unused image imports, unused props, react-refresh export constraints). No new lint errors introduced. |
| Overflow visibility | Overflow quantity is rendered in cart page and drawer text. A dedicated overflow management UI (adjust/remove overflow) is deferred to CP5.2 merge flow. |
| TradePage hardcoded listing | `TradePage` still hardcodes "Toyota Raize 2020" and ignores `/trade/:id` (pre-existing placeholder; deferred to trade-flow redesign). Price now uses canonical formatter but the listing linkage is unchanged. |

---

## 9. Final Git status

`git status --porcelain=v1` shows only the intended CP5.1.2 source/test/doc changes plus the pre-existing CP4/CP4.1/CP5.0/CP5.1 working-tree changes. `dist/` is a build artifact and is not tracked.

- **Commits:** None made.
- **Pushes:** None.
- **Merges:** None.
- **Deployments:** None.

HEAD remains `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` on `phase1/foundation`.

---

## 10. Verdict

**PASS**

CP5.1.2 compliance corrections are complete:
- All unsupported shipping promises removed from CartPage, CartDrawer, and ProductPage.
- No invented tax or shipping charges; subtotal only.
- Quantity overflow (limit 99) is visible in the UI, persisted to `cart:v2`, survives reload, and is correctly computed on update.
- All prices route through canonical `formatMoney` with PKR and South Asian grouping.
- No remaining manually formatted prices or currency concatenation in production code.
- All CP3 guest handoff security behavior preserved.
- 239 tests pass, build succeeds, lint matches baseline (33 errors / 2 warnings).

No commits, pushes, merges, or deployments were performed. CP5.2 remains untouched. Stopping for owner review.
