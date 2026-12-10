# Deals on Wheels — Phase 2 CP5.1.1 Owner-Decision Compliance Verification

**Checkpoint:** Phase 2, CP5.1.1  
**Mode:** Strictly read-only. No source files were edited, no localStorage modified, no Firebase operations performed, no configuration/dependency changes, no commits/pushes/merges/deploys.  
**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch:** `phase1/foundation`  
**HEAD:** `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` (unchanged from CP5.1 starting HEAD)  
**Date:** 2026-11-10  
**Verdict:** REQUIRES CORRECTION

---

## 1. PKR formatting

### 1.1 Canonical `formatMoney` usage (compliant)

Every price-bearing surface below routes through the single canonical implementation
`src/data/money.js` `formatMoney(money)`, which emits `Rs ` + South Asian digit
grouping (e.g. `Rs 299.99`, `Rs 32,20,000`, `Rs 1,26,00,000`) and never drops
non-zero paisa.

| Surface | File | Line(s) | Implementation |
|---|---|---|---|
| Category/product cards (grid) | `src/components/CategoryGrid.jsx` | 63 | `formatMoney(item.price)` |
| Category cards — original price | `src/components/CategoryGrid.jsx` | 92 | `formatMoney(item.originalPrice)` |
| Category cards (list view) | `src/components/CategoryGrid.jsx` | 199, 202 | `formatMoney(item.price)` / `formatMoney(item.originalPrice)` |
| Product detail price | `src/pages/ProductPage.jsx` | 173 | `formatMoney(product.price)` |
| Product detail original price | `src/pages/ProductPage.jsx` | 184 | `formatMoney(product.originalPrice)` |
| Vehicle detail price | `src/pages/BuySellProductPage.jsx` | 191 | `formatMoney({ currency: product.currency \|\| 'PKR', amountMinor: product.priceMinor })` |
| Cart page item price | `src/pages/CartPage.jsx` | 92–94 | `formatMoney(item.unitPrice)` when resolved, else legacy string |
| Cart page subtotal/total | `src/pages/CartPage.jsx` | 111, 119 | `formatMoney(subtotal)` / `formatMoney(total)` |
| Cart drawer item price | `src/components/CartDrawer.jsx` | 104 | `formatMoney(item.unitPrice)` when resolved, else legacy string |
| Cart drawer subtotal/total | `src/components/CartDrawer.jsx` | 146, 154 | `formatMoney(cartTotals.subtotal)` / `formatMoney(cartTotals.total)` |

The canonical formatter is `src/data/money.js` lines 241–247 (`formatMoney`) and
215–233 (`groupSouthAsian`). There is a single source of truth for PKR rendering.

### 1.2 Remaining manually formatted / duplicated pricing (NON-COMPLIANT)

Two surfaces still render prices directly as authored/formatted strings instead of
going through `formatMoney`. This is duplicated formatting logic and an
inconsistency with the canonical contract.

| File | Line | Code | Issue |
|---|---|---|---|
| `src/pages/BuySellPage.jsx` | 285 | `<h3 ...>{car.price}</h3>` | Renders the raw authored `price` display string (`Rs 32,20,000`, etc.) instead of `formatMoney({ currency, amountMinor: car.priceMinor })`. |
| `src/pages/TradePage.jsx` | 168 | `<div className="price-badge">Rs 63,84,000</div>` | Hardcoded manually-formatted PKR string, not linked to listing `2` and not produced by `formatMoney`. |

These do not break the PKR currency contract (both happen to display PKR), but they
violate the "single canonical `formatMoney` implementation / no duplicated
formatting logic" requirement.

---

## 2. Shipping and tax

### Owner decision
- No invented tax or shipping charges.
- Show subtotal only until actual policies are established.

### Required check
Report whether any UI still displays:
- "Free shipping"
- Shipping thresholds or promotional promises
- Tax rows or tax amounts
- A grand total implying a shipping/tax policy

### Findings (NON-COMPLIANT — REQUIRES CORRECTION)

**Tax:** None. The hardcoded 10% tax row was removed from `CartPage.jsx` and
`CartDrawer.jsx`. No tax row or tax amount is rendered anywhere in the cart UI.
**Compliant.**

**Shipping / grand total:** The cart `total` equals `subtotal` because
`cartTotals.shipping` and `cartTotals.tax` are zero `PKR` money objects
(`src/context/CartContext.jsx`, cartTotals memo). Numerically there is no
invented charge. However, the UI still renders an explicit "Shipping" row with
the value "Free", which is an invented shipping promise/promotional statement:

- `src/pages/CartPage.jsx` lines 113–116:
  ```jsx
  <div className="cart-summary-row">
      <span>Shipping</span>
      <span className="text-green-400">Free</span>
  </div>
  ```
- `src/components/CartDrawer.jsx` lines 148–151:
  ```jsx
  <div className="flex items-center justify-between text-gray-400">
      <span>Shipping</span>
      <span className="text-green-400">Free</span>
  </div>
  ```

Additionally, `src/pages/ProductPage.jsx` lines 293–295 render promotional
shipping copy inside the shipping tab:
```jsx
<h3 className="shipping-title">Free Shipping</h3>
<p className="shipping-text">
    Free standard shipping on eligible orders. Expedited shipping available at checkout.
</p>
```

**Violation:** The owner decision states "No invented tax or shipping charges.
Show subtotal only until actual policies are established" and explicitly asks to
confirm no UI still displays "Free shipping", shipping thresholds, or promotional
promises. The "Shipping: Free" rows and "Free Shipping" copy contradict this.
**This must be corrected** by removing the Shipping rows from `CartPage.jsx` and
`CartDrawer.jsx`, and neutralizing or removing the "Free Shipping" copy in
`ProductPage.jsx` (leaving only Subtotal and Total).

---

## 3. Quantity overflow (limit 99)

### Implementation

- `src/data/cartLimits.js` defines `MAX_QUANTITY_PER_ITEM = 99` and
  `splitQuantity(requested, maxQuantity)`, which returns
  `{ quantity: Math.min(requested, max), overflowQuantity: requested - max }`.
  Inputs are not mutated.
- `src/context/CartContext.jsx`:
  - `addToCart` (lines ~292–334): applies `splitQuantity(existingItem.quantity + 1, MAX_QUANTITY_PER_ITEM)` for existing items and `splitQuantity(1, ...)` for new items; `overflowQuantity` is written onto the cart line and persisted.
  - `updateQuantity` (lines ~357–372): applies `splitQuantity(quantity, MAX_QUANTITY_PER_ITEM)`; `overflowQuantity` is preserved on the line.
- Persistence: `overflowQuantity` is part of each cart line and is written to
  `cart:v2` by `commitCart` → `saveCartItems`. On reload,
  `src/data/cartStorage.js` `loadCartItems` spreads each v2 item
  (`{...item, quantity: normalizeQuantity(item.quantity)}`), so `overflowQuantity`
  survives cart reload unchanged.

### Compliance assessment

| Requirement | Status | Evidence |
|---|---|---|
| Overflow above 99 preserved (not discarded) | PASS | `splitQuantity` returns `overflowQuantity`; line retains it |
| Survives cart reload / persistence | PASS | `overflowQuantity` is stored in `cart:v2` and restored on load |
| Survives update | PASS | `updateQuantity` recomputes and retains overflow |
| Visible to the user / explicitly available for resolution | LIMITATION | `CartPage.jsx` line 81 and `CartDrawer.jsx` line 116 render only `item.quantity` (the capped allowed quantity). `overflowQuantity` is preserved in data but **not rendered** anywhere in the cart UI, and `cartTotals.unitCount` (line ~380) sums only the allowed quantity. The user cannot see how many units overflowed. |

**Assessment:** Overflow is recoverable and preserved in storage, satisfying the
"preserved for explicit resolution" part of the decision, but it is **not visible
to the user in the cart UI**. To fully comply ("visible to the user or explicitly
available for resolution"), the cart UI should render the overflow quantity (and
`cartTotals` should perhaps expose it) so the user can act on it.

---

## 4. Money safety

### Implementation

- Persisted money: every resolved cart line carries
  `unitPrice: { currency: 'PKR', amountMinor: <integer paisa> }` and
  `priceStatus: 'resolved'`. Authored product prices in
  `src/data/catalog/products.js` use `priceMinor` / `originalPriceMinor`
  (integer paisa). Vehicle prices use `priceMinor` (`src/data/cars.jsx`).
- No floating-point cart arithmetic: `src/context/CartContext.jsx` `cartTotals`
  uses `addMoney` / `multiplyMoney` from `src/data/money.js`, which operate on
  integer `amountMinor`. No `parseFloat`, `toFixed` on monetary values, or
  `replace(/[^0-9.]/g, '')` in totals or persistence.
- No formatted-string parsing in persistence/totals: `parsePKRDisplay`
  (`src/data/money.js` lines 158–209) is invoked only at add-to-cart time to
  classify legacy string prices; totals never parse strings.
- Legacy USD / ambiguous prices preserved and excluded from PKR totals:
  - `priceStatus` values: `resolved`, `unsupported-currency`, `ambiguous-currency`,
    `invalid`, `missing`.
  - `src/context/CartContext.jsx` cartTotals adds to subtotal only when
    `priceStatus === 'resolved'` and `isValidMoney(item.unitPrice)`.
  - Unresolved lines keep `legacyPrice` and `unitPrice: null`, contribute `0` to
    the PKR subtotal, and set `cartTotals.complete = false`.
  - `CartPage.jsx` line 92–94 and `CartDrawer.jsx` line 104 render `legacyPrice`
    for unresolved lines.

### Test evidence

- `src/data/money.test.js`: valid/invalid money, exact add/multiply/sum,
  half-up rounding, `parsePKRDisplay` accepts `Rs299.99` / `Rs 32,20,000` and
  rejects `$399.00`, `Rs$1,200.50`, bare numbers, malformed grouping;
  `formatMoney` golden strings.
- `src/context/CartContext.test.jsx`: excludes unresolved legacy items from PKR
  subtotal (`cartTotal` stays 0 for `$`-priced items), `unresolvedLineCount`,
  `complete` flag.

**Assessment: PASS.** Money safety requirements are fully met.

---

## 5. CP3 security regression

### Implementation

`src/data/cartStorage.js` preserves every CP3 guest-handoff function and
protection unchanged:

| CP3 protection | Implementation location | Status |
|---|---|---|
| UID-bound guest handoff | `bindGuestHandoffToUid` (refuses to bind to a different UID; idempotent for same UID) | PASS |
| Foreign UID isolation | `persistGuestHandoff` returns `false` on `HANDOFF_STATUS.MISMATCH`; foreign handoff snapshot preserved byte-for-byte | PASS |
| Explicit recovery | `recoverGuestCart` requires matching bound UID + empty visible cart; never clears/mutates handoff; repeated recovery is idempotent no-op | PASS |
| Verified-migration-only clearing | `clearGuestHandoff` requires `HANDOFF_CLEAR_GUARD` (`'verified-cart-migration-completed'`); any other call is refused with a console warning | PASS |
| Handoff key separation | `cart:handoff` distinct from `cart` / `cart:v2`; never written by cart save | PASS |

`CartContext.jsx` `resolveIdentity`, `ensureAnonymousSession`, and the
`onAuthStateChanged` effect (bind on anonymous UID restore, clear visible cart
only on customer logout) are unchanged from CP3.

### Test evidence

- `src/data/cartStorage.test.js` and `src/context/CartContext.test.jsx` cover:
  - pending/bound handoff lifecycle, UID mismatch refusal, recovery refusal
    without identity / on mismatched UID / on non-empty cart,
  - handoff preserved across recovery, clear guarded by verified-migration token,
  - foreign UID handoff never overwritten.

**Assessment: PASS.** CP3 security is not weakened.

---

## 6. Test, build, and lint summary (read-only verification)

| Gate | Result |
|---|---|
| Unit tests | **231 passing** across 14 test files (`npx vitest run`) |
| Production build (`npm run build`) | **Successful** |
| Lint (`npm run lint`) | **33 errors / 2 warnings** — identical to the CP5.1 starting baseline; no new lint errors introduced |

---

## 7. Compliance summary by decision

| Owner decision | Assessment |
|---|---|
| PKR formatting via canonical `formatMoney` / South Asian grouping | PASS with 2 duplicated-formatting exceptions (BuySellPage.jsx:285, TradePage.jsx:168) |
| No invented tax/shipping; subtotal only | **REQUIRES CORRECTION** — "Shipping: Free" rows in CartPage.jsx:113–116 and CartDrawer.jsx:148–151; "Free Shipping" copy in ProductPage.jsx:293–295 |
| Quantity overflow limit 99, preserved & visible/resolvable | PASS WITH LIMITATION — overflow preserved in data and survives reload/update, but not rendered in the cart UI |
| Money safety (integer paisa, no float, no string parsing in totals, legacy preserved/excluded) | PASS |
| CP3 security (UID binding, foreign isolation, explicit recovery, verified-migration clear) | PASS |

---

## 8. Required corrections

1. **CartPage.jsx** — Remove the "Shipping: Free" row (lines 113–116). Keep only Subtotal and Total.
2. **CartDrawer.jsx** — Remove the "Shipping: Free" row (lines 148–151). Keep only Subtotal and Total.
3. **ProductPage.jsx** — Neutralize or remove the "Free Shipping" heading and promotional copy (lines 293–295) so no shipping policy/promise is implied.
4. **BuySellPage.jsx** — Route line 285 `{car.price}` through `formatMoney({ currency: 'PKR', amountMinor: car.priceMinor })`.
5. **TradePage.jsx** — Route line 168 `Rs 63,84,000` through `formatMoney` using listing `2`'s `priceMinor` (or leave as a known placeholder pending trade-flow redesign; at minimum do not duplicate a manually formatted price).
6. **(Recommended) Cart UI** — Render `overflowQuantity` in `CartPage.jsx`/`CartDrawer.jsx` so overflow above 99 is visible to the user and explicitly available for resolution.

---

## 9. Final verdict

**REQUIRES CORRECTION**

The implementation satisfies the PKR money contract, money safety, quantity-limit preservation, and CP3 security requirements. However, it directly violates the explicit owner shipping/tax decision: the cart page and cart drawer still render a "Shipping: Free" row, and the product page still contains "Free Shipping" promotional copy. These are concrete, bounded corrections (removing three rows/blocks of JSX) and do not affect any other subsystem.

No source files were edited, no localStorage was modified, no Firebase operations were performed, no configuration or dependencies changed, and no commits/pushes/merges/deploys occurred during this verification. HEAD remains `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` on `phase1/foundation`.

Stopping for owner review.
