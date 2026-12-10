# Deals on Wheels — Phase 2 CP5.1 Product Identity and Money Contracts

**Checkpoint:** Phase 2, CP5.1  
**Mode:** Read-only implementation planning and architecture validation  
**Repository:** `C:\Users\durra\Downloads\Compressed\DealsonWheels-repo-clone-20261105-232808`  
**Branch / verified HEAD:** `phase1/foundation` / `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3`  
**Date:** 2026-11-10  
**Change class:** Documentation only. No application source, dependency, Firestore, Security Rules, Cloud Function, or persisted browser data was changed.

---

## 1. Verdict

**READY WITH CONDITIONS**

The current catalog can be given permanent product identities without relying on array positions, and all current PKR-denominated source prices can be converted deterministically to integer paisa. The repository and cart boundaries are already strong enough to absorb the change without a UI rewrite.

The conditions are real, not cosmetic:

1. Explicit product records must be authored for all 77 currently generated parts products. Identity must come from authored literals, not from a hash, index, sort order, or display name computed at runtime.
2. The two hardcoded USD detail prices (`$399.00`, `$499.00`) and the USD shipping copy (`$100`) cannot be converted to PKR without inventing an exchange rate or a shipping policy. They must be replaced from authored PKR data or neutralized; they must never be silently interpreted as PKR.
3. Existing persisted cart items are not all convertible. `$`-priced and numeric-priced legacy items must be preserved as unresolved snapshots, not guessed into PKR.
4. The approved per-item quantity limit has no numeric value yet, and no tax or shipping policy has been approved. The implementation can define the mechanism, but cannot enforce a specific limit or a new tax/shipping policy until those values are supplied.
5. Existing tests characterize the current positional IDs and the ignored product-detail ID. Those tests must be intentionally replaced with the new contracts; they cannot be kept unchanged.

No item above blocks the architecture. Each is a bounded owner/content decision or a planned test update.

---

## 2. Verified Git baseline

The repository was inspected before any file was written.

| Check | Result |
|---|---|
| Current branch | `phase1/foundation` |
| Current HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Upstream | `origin/phase1/foundation` |
| Remote branch HEAD | `ea2f4b0195468b8b53b09dd44305a41dbf40a2b3` |
| Branch/history match | Yes; expected baseline confirmed |

Working tree before this report was created:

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

These are pre-existing CP4/CP4.1/CP5.0 work items. No CP5.1 source, configuration, dependency, or Firestore change was made. The only file created by this checkpoint is this report.

Carried baseline from the CP5.0 readiness checkpoint (not re-executed here so that the checkpoint remains strictly read-only):

- 160 tests passing.
- Production build successful.
- Lint: 33 errors / 2 warnings.

No secret, environment-variable value, Firebase credential, or `.env.local` content was read or printed.

---

## 3. Product identity findings

### 3.1 Product source inventory

There are two independent product worlds.

| World | Source | Runtime form | Persistence | Identity quality |
|---|---|---|---|---|
| Parts catalog | `src/data/categories.jsx` | Authored categories and child categories | None; module import | Category keys and child IDs are authored and stable |
| Parts products | `src/data/providers/catalog/staticProvider.js` | Generated at call time from three parallel maps and one shared seed array | None | **No independent product record; positional IDs** |
| Parts product detail | `src/data/providers/catalog/staticProvider.js` | One placeholder shape per valid child category | None | **Route `productId` is copied but not resolved** |
| Vehicle marketplace | `src/data/cars.jsx` | Authored `tradeInventory` array of nine listings | None | Numeric IDs `1`–`9`; exact string lookup |
| Cart | Cart context plus `localStorage` | Flat product snapshots | `cart` and `cart:handoff` | Keyed by `item.id`; mixed legacy IDs |
| Orders / checkout / inventory | — | Absent | None | No authoritative inventory exists |

### 3.2 Category and child-category identity

- Top-level categories are object keys: `exterior`, `interior`, `tech`.
- Child categories are authored records with `id`, `name`, `icon`, `image`, `description` in `categories.jsx`.
- Current child IDs are `wheels`, `bumpers`, `headlights`, `taillights`, `wraps`, `spoilers`, `seats`, `steering`, `lighting`, `mats`, `audio`, `screens`, `dashcams`, `tuning`.
- Child IDs are only scoped within a parent category by contract, although today they happen to be globally unique.
- `icon` is a Lucide React component and is not serializable. It must not cross a persistence or Firestore boundary.

**Conclusion:** category and child-category routes are already stable. They should not be renamed or re-keyed in CP5.1. Product identity must attach to the product record, not to the category key.

### 3.3 Generated product construction

`getGeneratedProducts(type, childId)` currently:

1. Resolves the child category.
2. Reads `productImages[childId]` and `productDescriptions[childId]`.
3. Uses the image count as the product count, defaulting to six.
4. Indexes a shared six-entry `productData` array with `i % 6`.
5. Computes `discountedPrice = originalPrice * (1 - discount / 100)` in binary floating point.
6. Emits:

```js
{
  id: `${childId}-product-${i}`,
  name: categoryDescs[i]?.name || `${childItem.name} Pro Kit ${i + 1}`,
  description: categoryDescs[i]?.desc || `Premium ${childItem.name.toLowerCase()} upgrade package`,
  image: categoryImages[i % categoryImages.length] || childItem.image,
  icon: childItem.icon,
  originalPrice: `Rs${data.originalPrice.toFixed(2)}`,
  price: `Rs${discountedPrice.toFixed(2)}`,
  discount: data.discount,
  rating: data.rating,
  reviewCount: data.reviewCount
}
```

There are **77 generated products across 14 child categories** with the current maps:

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

Important consequences:

- There is no product entity. The "product" is recomputed every call.
- Product identity is an array position: `wheels-product-0` means "the first item in the current image array."
- Sorting in `ChildCategoryPage` does not currently change IDs because sorting happens after generation, but any reordering of source arrays, image maps, or descriptions would silently change identity.
- Description arrays shorter than image arrays produce fallback names such as `Taillights Pro Kit 6`. These fallback names are displayed products and need explicit identities if they remain in the catalog.
- Images are reused, and some products share the same image. Image identity cannot be used as product identity.
- `productData` is shared by index modulo six across all categories. Price/rating/review seeds are not evidence of a distinct product.
- The unused `lights` image map is not a child category and produces no route-addressable product.

### 3.4 Product detail routing and lookup

Current route: `/category/:type/:childId/:productId` → `ProductPage`.

`getProductDetail(type, childId, productId)`:

- Resolves only `type` and `childId`.
- Ignores `productId` for lookup.
- Returns the same placeholder for **any** `productId` under a real child category.
- Sets `id` to the route string without validation.
- Uses the child category’s name, description, and hero image as if they were the product’s.
- Uses hardcoded `$399.00`, rating `4.5`, reviews `128`, specifications, features, `inStock`, and `stockCount`.
- `ProductPage` additionally renders a hardcoded `$499.00` struck-through price and `Save 20%` badge, and USD shipping copy.

This is explicitly characterized by `src/data/catalogRepository.test.js` and `src/App.test.jsx`. It is a known defect, not intended lookup behavior.

**Implication:** valid route IDs that currently render a placeholder must not be mapped by guessing from the child category. The product ID must resolve to a concrete authored product, or the page must show its existing safe not-found state.

### 3.5 Vehicle identity and lookup

- `tradeInventory` has nine listings with numeric `id` values `1`–`9`.
- `vehicleProvider.getVehicleById(id)` compares `String(item.id) === id`.
- Exact strings are required: `"1"` works; `"01"` and `"1abc"` return `undefined`.
- `BuySellProductPage` renders a safe "Car not found" state for unknown IDs.
- Vehicle listings are not currently addable to the cart.
- `TradePage` ignores its `/trade/:id` route parameter and hardcodes the Toyota Raize card and price.

**Conclusion:** vehicle identity is already stable for the current dataset. CP5.1 should preserve the numeric values and exact-match behavior, and only add a money representation. Renaming vehicle IDs to a new scheme would be an unnecessary route break.

### 3.6 Repository/provider contracts

`catalogRepository.js` exposes:

- `getCategoryEntries()`
- `getCategory(type)`
- `getChildCategory(type, childId)`
- `getGeneratedProducts(type, childId)`
- `getProductDetail(type, childId, productId)`

`compose.js` is the single provider selection point. This boundary should be preserved. Pages must continue to import the repository, not the provider or raw data.

`vehicleRepository.js` exposes listing and exact-ID lookup. The same boundary should be preserved.

### 3.7 Cart item references and persisted identity

The persisted cart is a flat array under `localStorage['cart']`. Items are full product snapshots, not references. Matching, quantity updates, and removal use strict `item.id` equality.

Current cart IDs observed in source and tests include:

- `wheels-product-0` (generated catalog ID)
- `wheel-1` (test fixture, not a catalog product)
- `foreign` (test fixture)
- `existing` (test fixture)
- Numeric vehicle IDs exist in inventory, but vehicles are not added to the cart today.

The cart validator accepts string or number IDs and any `name` string; it does not validate that the ID exists in the catalog. Legacy carts therefore contain IDs that no current repository can resolve. Those items must not be dropped or renamed silently.

### 3.8 Test and fixture dependence on positional identity

The following tests encode current behavior:

- `catalogRepository.test.js` expects IDs `wheels-product-0` through `wheels-product-5`.
- `catalogRepository.test.js` expects `price: 'Rs299.99'` and `originalPrice: 'Rs399.99'`.
- `catalogRepository.test.js` expects the detail placeholder `price: '$399.00'` and expects an ignored product ID to return the placeholder.
- `App.test.jsx` renders `/category/exterior/wheels/this-product-does-not-exist` and expects `$399.00`.
- `CartContext.test.jsx`, `cartStorage.test.js`, `AuthContext.test.jsx`, and `AuthModal.test.jsx` use `$`-priced legacy fixtures such as `$1,200.50`, `$100`, and `$1`, plus unknown IDs.

These tests are evidence of current behavior, not desired contracts. CP5.1 must replace them deliberately and explain each replacement.

### 3.9 Product identity risk summary

| Risk | Current reality | Required response |
|---|---|---|
| Positional IDs | `${childId}-product-${i}` | Author explicit IDs; never derive from position |
| No product entity | Rebuilt from arrays | Create an authored product record set |
| Detail ignores ID | Any ID renders placeholder | Resolve through repository; invalid → safe not-found |
| Duplicate/reused data | Images and seeds repeat | Do not use image or seed as identity |
| Fallback names | `Taillights Pro Kit 6` | Give displayed fallback products explicit records or remove them intentionally |
| Legacy cart IDs | `wheel-1`, `foreign`, etc. | Preserve as legacy/unresolved; never invent mappings |
| Vehicle ID scheme | Numeric 1–9 | Preserve exact behavior; do not renumber |

---

## 4. Money representation findings

### 4.1 Price inventory

| Surface | File | Current representation | Currency signal | Convertible to PKR paisa? |
|---|---|---|---|---|
| Parts card price | `staticProvider.js` | `"Rs299.99"` | `Rs` | Yes; source value is PKR major units |
| Parts card original price | `staticProvider.js` | `"Rs399.99"` | `Rs` | Yes; source value is PKR major units |
| Parts discount | `staticProvider.js` | integer percent (10–30) | none | Yes; needs defined rounding |
| Parts detail price | `staticProvider.js` | `"$399.00"` | `$` (USD) | **No** without an exchange rate or authored PKR value |
| Parts detail struck price | `ProductPage.jsx` | `"$499.00"` and `"Save 20%"` | `$` | **No**; also disagrees with the 25% discount on the first seed |
| Parts shipping copy | `ProductPage.jsx` | `"over $100"` | `$` | **No**; shipping threshold is not authored data or an approved policy |
| Cart item unit price | `CartContext.jsx` | raw `item.price` string | mixed | Only if the string has an explicit `Rs`; `$` and numeric are ambiguous |
| Cart page subtotal/tax/total | `CartPage.jsx` | `"Rs$" + float.toFixed(2)` | malformed `Rs$` | No; formatting bug and float arithmetic |
| Cart drawer subtotal/total | `CartDrawer.jsx` | `"Rs$" + float.toLocaleString()` | malformed `Rs$` | No; formatting bug and float arithmetic |
| Cart total calculation | `CartContext.jsx` | `parseFloat(price.replace(/[^0-9.]/g, ''))` | none | No; strips currency and grouping, can yield `NaN` |
| Vehicle listing price | `cars.jsx` | `"Rs 32,20,000"` | `Rs` + South Asian grouping | Yes; exact whole rupees |
| Vehicle filter/sort | `BuySellPage.jsx` | `parseFloat(price.replace(/[Rs,]/g, ''))` | `Rs` | Yes for current data, but float and locale-fragile |
| Vehicle detail price | `BuySellProductPage.jsx` | displays `product.price` string | `Rs` | Yes, via repository |
| Trade target price | `TradePage.jsx` | hardcoded `"Rs 63,84,000"` | `Rs` | Yes, but it is a duplicate literal, not linked to listing `2` |
| Trade-in estimate input | `TradePage.jsx` | free text labelled `Rs` | label only | Not a stored money value; D10 remains unresolved |
| Product detail reviews, ratings | inline literals | not money | — | Out of money scope |

### 4.2 Confirmed defects and ambiguities

1. **Positional price generation uses binary floating point.**
   `originalPrice * (1 - discount / 100)` is then formatted with `toFixed(2)`. The persisted/domain value must become an integer before any formatting.

2. **The detail page is in USD while the catalog is in Rs.**
   The same conceptual product can display `Rs299.99` on a card and `$399.00` on detail. These are not two representations of one amount; they are conflicting literals with different currency symbols.

3. **The detail page ignores which product was selected.**
   The `$399.00` does not correspond to the card’s `Rs299.99`, and the route ID is not used. There is no defensible one-to-one conversion.

4. **Cart totals are malformed and float-based.**
   `"Rs$"` is produced by prefixing `Rs` to a formatter that already includes `$` behavior, or by concatenating `Rs$` directly. `getPriceValue` strips all non-digit/dot characters, so `$1,200.50` becomes `1200.50` with no currency awareness.

5. **Vehicle prices use South Asian grouping.**
   `"Rs 1,26,00,000"` is 12,600,000 rupees, not 126,000,000. Naive Western grouping assumptions are wrong. Parsing must treat commas only as grouping separators and validate the digits, not reinterpret groups.

6. **Cart page and drawer disagree.**
   Cart page adds a hardcoded 10% tax; the drawer shows `cartTotal` as both subtotal and total with no tax. This is existing behavior, not an approved tax policy.

7. **Unknown or missing prices are treated as zero or `NaN`.**
   The current parser returns `0` for falsy values and can return `NaN` for text such as `"Free"`. Neither is a valid money value.

### 4.3 Values that cannot be converted reliably

| Value | Reason | Required behavior |
|---|---|---|
| `$399.00` detail placeholder | USD symbol; no exchange rate or PKR source | Do not convert; replace with authored PKR product data or remove |
| `$499.00` struck price | USD symbol and no corresponding authored original price | Replace with the selected product’s authored original price |
| `$100` shipping copy | USD threshold with no approved PKR threshold | Replace with neutral copy or an owner-approved PKR threshold |
| Legacy cart `price: "$1,200.50"` | USD symbol; current code strips the symbol | Preserve snapshot; mark `unsupported-currency`; do not count as PKR |
| Legacy cart numeric `price: 399.99` | No currency code; current code assumes major units | Preserve; mark `ambiguous-currency`; do not guess |
| Legacy cart `price: "Rs$1200.50"` | Malformed currency prefix | Preserve; mark `invalid`; do not guess |
| Trade-in estimate string | Customer free text; not authoritative | Keep as form input; convert only after validation and an approved money policy |
| `postedTime` / relative dates | Not money, but similarly non-convertible | Do not parse into timestamps |

### 4.4 Source price values that are safely convertible

Parts seeds (current display → integer paisa):

| Seed | Original | Discount | Current discounted display | Original paisa | Discounted paisa |
|---:|---:|---:|---|---:|---:|
| 1 | 399.99 | 25% | Rs299.99 | 39999 | 29999 |
| 2 | 599.99 | 15% | Rs509.99 | 59999 | 50999 |
| 3 | 299.99 | 30% | Rs209.99 | 29999 | 20999 |
| 4 | 799.99 | 20% | Rs639.99 | 79999 | 63999 |
| 5 | 449.99 | 10% | Rs404.99 | 44999 | 40499 |
| 6 | 649.99 | 18% | Rs532.99 | 64999 | 53299 |

Vehicle prices (exact whole PKR → paisa):

| ID | Current display | Paisa |
|---:|---|---:|
| 1 | Rs 32,20,000 | 322,000,000 |
| 2 | Rs 63,84,000 | 638,400,000 |
| 3 | Rs 42,56,000 | 425,600,000 |
| 4 | Rs 35,56,000 | 355,600,000 |
| 5 | Rs 65,80,000 | 658,000,000 |
| 6 | Rs 72,80,000 | 728,000,000 |
| 7 | Rs 1,26,00,000 | 1,260,000,000 |
| 8 | Rs 1,87,60,000 | 1,876,000,000 |
| 9 | Rs 68,88,000 | 688,800,000 |

All listed values are below `Number.MAX_SAFE_INTEGER`.

---

## 5. Approved decision mapping

The following decisions are constraints and are not reopened here.

| Decision | Implementation consequence |
|---|---|
| **D1 — PKR (`Rs`)** | One currency code, `PKR`, at every domain/persistence boundary. `$` values are not converted. Vehicle and parts values are PKR. Display uses `Rs`. |
| **D4 — integer minor units** | Money is `{ currency: 'PKR', amountMinor: number }`, where one rupee is 100 paisa. No float is stored or summed. Formatting is the only decimal boundary. |
| **D5 — permanent stable product IDs** | Explicit authored IDs, never `${childId}-product-${i}`, never a sort index, never a hash of display text. Legacy positional strings are aliases only. |
| **D11 — separate UID-scoped carts; merge with conflict reporting** | Guest and customer carts remain separate. Merge is a server-authoritative operation. Guest quantities are never discarded; conflicts are visible and require confirmation. |
| **D14 — per-item limits and server-side stock validation** | Quantity limits are enforced at add/update/merge. When authoritative inventory exists, the server validates stock. Overflow/insufficient stock is preserved for explicit resolution, not truncated silently. |
| **CP5-M1 — trusted server migration authority** | The client never writes the final merged cart or claim state. Cloud Function/Firestore transaction performs the merge and validation. |
| **CP5-M2 — short-lived one-time guest claim** | Claim capability is tied to the original anonymous UID and target customer UID, expires quickly, is single-use, and is stored as a hash server-side. |
| **CP5-M5 — visible merge summary** | The merge preview, conflicts, and final result are shown to the user. Confirmation is required before commit. No silent discard. |

### 5.1 Scope boundary between CP5.1 and CP5.2

CP5.1 delivers:

- Stable product IDs and lookup.
- Money utilities and source conversion.
- Repository contracts and UI formatting.
- Legacy cart read compatibility and canonical v2 cart shape.
- Pure merge/limit logic and tests.
- Firestore migration prerequisites and data shape.

CP5.1 does **not** deliver:

- Firestore writes, Rules, indexes, or emulator configuration.
- Cloud Function implementation.
- Guest-claim capability issuance or verification.
- Automatic guest-to-customer merge UI.
- Checkout, payments, tax policy, shipping policy, or order creation.
- Deletion or migration of existing `localStorage` data.

CP5.2 consumes the contracts and builds the server-authoritative merge.

---

## 6. Proposed stable product identity design

### 6.1 ID format

Canonical parts product ID:

```text
parts-<childId>-<authored-slug>
```

Examples:

```text
parts-wheels-forged-alloy-wheels-18
parts-wheels-chrome-racing-rims-19
parts-taillights-taillights-pro-kit-6
```

Rules:

- Lowercase ASCII letters, digits, and hyphens only.
- Starts with `parts-`.
- Globally unique across all parts products.
- No `/`, `\`, `:`, `%`, spaces, or dots; safe in URLs and Firestore document IDs.
- The slug is **authored once** and is never recomputed from the current name.
- The ID remains unchanged if the product name, description, image, price, rating, or array order changes.
- A product is never identified by image URL, display name, seed index, or sort position.

Vehicle IDs remain `"1"`–`"9"` at the route boundary. They are already stable and exact-match. Do not renumber them.

### 6.2 Authored product records

Create `src/data/catalog/products.js` (or an equivalent single authored module) containing explicit records for every currently displayed parts product. Each record contains:

```js
{
  id: 'parts-wheels-forged-alloy-wheels-18',
  categoryId: 'exterior',
  childId: 'wheels',
  name: 'Forged Alloy Wheels 18"',
  description: 'Lightweight forged aluminum construction with premium finish',
  image: '/images/wheels/chrome_racing_rim_black.png',
  originalPriceMinor: 39999,
  discountPercent: 25,
  rating: 4.8,
  reviewCount: 234,
  specifications: { /* existing placeholder or product-specific */ },
  features: [ /* existing placeholder or product-specific */ ],
  inStock: true,
  stockCount: 12
}
```

The initial records must reproduce the current 77 displayed products exactly, including fallback names. Content authors may improve names/descriptions later; identity does not change.

Do **not** generate IDs from names at runtime. A slug is a literal part of the authored record.

### 6.3 Legacy ID alias map

Create `src/data/catalog/legacyProductIds.js` with a literal map:

```js
export const legacyProductIdAliases = Object.freeze({
  'wheels-product-0': 'parts-wheels-forged-alloy-wheels-18',
  'wheels-product-1': 'parts-wheels-chrome-racing-rims-19',
  // ... all 77 current positional IDs
});
```

Rules:

- The map exists only for inbound compatibility: old bookmarks, old cart items, and old links.
- New writes always use canonical IDs.
- Aliases are scoped by category/child. `getProductDetail('exterior', 'wheels', alias)` may resolve; the same alias under another child must fail.
- Every alias target must exist and be a canonical ID in the same child category.
- Tests assert:
  - The map covers exactly the set of positional IDs the old generator would have produced.
  - No alias maps to a missing or cross-category target.
  - No canonical ID equals a legacy alias.
  - No duplicate canonical IDs exist.

### 6.4 Repository API changes

`catalogRepository.js` remains the only page-facing boundary. Proposed additions/changes:

```js
getGeneratedProducts(type, childId)
  // Returns canonical IDs, Money prices, and authored records.
  // Unknown child -> [].

resolveProductId(type, childId, productId)
  // Returns { productId, canonical: boolean, legacyAlias: boolean } or null.
  // Accepts canonical ID scoped to child, or legacy alias scoped to child.
  // Rejects unknown, cross-category, malformed, or empty IDs.

getProductDetail(type, childId, productId)
  // Resolves canonical or legacy alias.
  // Unknown/ambiguous -> null. No placeholder fallback.
  // Returns product fields plus Money prices and the existing detail fields.

getProductById(productId)
  // Optional global lookup for cart/merge validation.
```

`ProductPage` uses the repository result. If `null`, it renders the existing "Product not found" state. There is no fallback to the first product or child hero.

### 6.5 What the detail page should render after CP5.1

To preserve the current layout, keep the existing hero, horizontal card, tabs, reviews, and button structure. Replace only the data source:

- Name, description, image: from the resolved product record.
- Price: resolved product `price` Money, formatted.
- Struck-through price: resolved product `originalPrice` Money, formatted.
- Badge: resolved product `discountPercent`, not a hardcoded `20%`.
- Specifications/features: retain the existing placeholder sets until real product content exists.
- Reviews: retain the existing placeholder review list until a review contract exists; do not imply it is product-specific data.
- Shipping copy: must be neutralized or supplied as PKR policy; see conditions.

This is a data correction, not a visual redesign. It does change the displayed amount and product name for valid product routes. That change is intentional and must be captured in updated tests.

---

## 7. Proposed money contract

### 7.1 Canonical shape

```js
// Domain/persistence shape. Not a display string.
{
  currency: 'PKR',
  amountMinor: 29999
}
```

- `currency` is required and exact-uppercase `PKR`.
- `amountMinor` is a non-negative safe integer number of paisa.
- PKR exponent is 2: 100 paisa = 1 rupee.
- Negative values are invalid for catalog prices, cart lines, shipping, tax, and totals.
- `NaN`, `Infinity`, non-integers, unsafe integers, missing currency, and unsupported currencies are invalid.
- Money must never be stored as a formatted string, a float major-unit number, or a locale-formatted value.

### 7.2 New money module

Create `src/data/money.js` with pure functions:

```js
export const CURRENCY = 'PKR';
export const MINOR_UNITS_PER_MAJOR = 100;

export const createMoney = (amountMinor, currency = CURRENCY) => ...
export const isValidMoney = (value) => ...

export const addMoney = (a, b) => ...
export const subtractMoney = (a, b) => ...          // reject negative result
export const multiplyMoney = (money, integerQuantity) => ...
export const percentageOfMoney = (money, percent) => ... // half-up
export const sumMoney = (values) => ...

export const majorStringToMinor = (major, fraction = '') => ...
export const parsePKRDisplay = (formatted) => ...
  // -> { ok: true, money } | { ok: false, reason }

export const formatMoney = (money, style = 'catalog') => ...
```

Prohibited in this module and all domain/persistence code:

- `parseFloat` of a display string.
- `String.prototype.replace(/[^0-9.]/g, '')` as a currency parser.
- Multiplying a major-unit float by 100 and using the result directly.
- `toFixed()` on a monetary value.

`toFixed()` may only be used inside the display formatter after exact integer decomposition, and even there explicit digit construction is preferred.

### 7.3 Rounding policy

All rounding is **half-up to the nearest paisa** for positive amounts.

Implement with integer arithmetic:

```js
// positive numerator/denominator
const roundHalfUp = (numerator, denominator) =>
  Math.floor((numerator + Math.floor(denominator / 2)) / denominator);
```

Rules:

- Source original prices are authored as integer paisa; no conversion rounding is needed for them.
- Discounted unit price:
  `discountedMinor = roundHalfUp(originalPriceMinor * (100 - discountPercent), 100)`.
- Round the discounted unit price once, before persisting it as a cart snapshot.
- Line total: `unitPrice.amountMinor * quantity` (exact integer multiplication).
- Subtotal: sum of exact line totals.
- Tax: `roundHalfUp(subtotalMinor * taxPercent, 100)`, once on the subtotal. Current UI uses 10%; this is existing behavior, not an approved tax policy.
- Shipping: zero in the current UI. Keep as a Money value when represented.
- Total: `subtotal + shipping + tax`, exact integer addition.
- Do not round intermediate additions and then round again.

### 7.4 Source conversion

**Parts seeds:** replace floating `originalPrice` with `originalPriceMinor` literals in the authored product records. Store `discountPercent` as an integer. Compute the discounted price with integer math. This removes the float at the source.

**Vehicles:** add `priceMinor` literals alongside the existing display string during migration:

```js
{
  id: 1,
  price: 'Rs 32,20,000',     // legacy display; may be retained for compatibility
  priceMinor: 322000000,
  currency: 'PKR'
}
```

The repository should expose `price: { currency: 'PKR', amountMinor: 322000000 }`. Components must use the Money object, not `price` parsing. The legacy `price` string may remain in authored data as a migration artifact or be removed once all consumers are migrated; it must not be used for arithmetic.

**Detail placeholders:** `$399.00` and `$499.00` are not converted. They are replaced by the resolved product’s authored PKR prices. If a route cannot resolve, the page shows not-found.

**Legacy cart strings:** convert only when the string has an explicit valid `Rs` prefix. `$`, `Rs$`, numeric values without currency, and malformed values remain unresolved snapshots. This is detailed in section 8.

### 7.5 Formatting boundary

Formatting happens only in the view layer or a view-only helper. It never feeds arithmetic.

`formatMoney(money, style)` supports the current visual styles explicitly:

| Style | Used by | Output behavior |
|---|---|---|
| `catalog` | Parts cards and product detail | `Rs` + digits, no space, no grouping, two fraction digits when paisa ≠ 0 |
| `listing` | Vehicle cards, vehicle detail, trade | `Rs ` + South Asian grouping, no fraction digits when paisa = 0 |
| `plain` | Tests/debug or neutral copy | `Rs ` + grouped or ungrouped as requested |

Examples that must be preserved exactly by the current styles:

```text
formatMoney({currency:'PKR', amountMinor:29999}, 'catalog')  -> 'Rs299.99'
formatMoney({currency:'PKR', amountMinor:322000000}, 'listing') -> 'Rs 32,20,000'
formatMoney({currency:'PKR', amountMinor:1260000000}, 'listing') -> 'Rs 1,26,00,000'
```

If paisa is non-zero in `listing` style, a defined fraction policy is required. Current vehicle data has no paisa, so `listing` can omit zero paisa. The formatter must not silently drop non-zero paisa; it should render it with two digits.

This preserves the existing visual presentation while centralizing formatting. Whether to unify the two visual styles into one is a product/design question, not required for the money contract.

---

## 8. Legacy cart compatibility strategy

### 8.1 Hard constraints

- Do not delete `localStorage['cart']`.
- Do not overwrite `localStorage['cart']` with a new schema.
- Do not delete or rebind `localStorage['cart:handoff']`.
- Do not drop items whose price, currency, or product ID cannot be resolved.
- Do not silently convert `$` or numeric prices to PKR.
- Do not block the user from viewing their existing cart.

### 8.2 Dual-key, read-legacy, write-v2 design

Keep the legacy key as an immutable read-only snapshot:

```text
cart             legacy v1 array (read-only)
cart:v2          canonical v2 cart (new writes)
cart:handoff     CP3 guest handoff v1 (unchanged)
```

Proposed provider behavior:

- `loadCartItems()`:
  1. Read `cart:v2` if present and valid.
  2. Otherwise read `cart` (v1), adapt each item in memory, and mark it `source: 'legacy'`.
  3. Do not write during load.
- `saveCartItems(items)`:
  - Write `cart:v2` only.
  - Never write, clear, or truncate `cart`.
  - If v2 write fails, return false and leave both keys intact.
- On the first user mutation after a legacy cart is loaded, the adapted items plus the mutation are written to `cart:v2`. The original `cart` remains.
- If both keys exist, `cart:v2` is authoritative for display. The legacy `cart` is preserved as a recovery/audit copy.
- Guest handoff stays on v1 for CP5.1. Recovery feeds v1 items through the same legacy adapter. A v2 handoff schema and server migration are CP5.2 work.

This satisfies the checkpoint restriction and gives CP5.2 a clean source to verify against.

### 8.3 Canonical cart v2 shape

```js
{
  schema: 'dealsonwheels.cart',
  version: 2,
  currency: 'PKR',
  items: [
    {
      id: 'parts-wheels-forged-alloy-wheels-18', // canonical for catalog items
      productId: 'parts-wheels-forged-alloy-wheels-18',
      source: 'catalog',
      name: 'Forged Alloy Wheels 18"',
      description: '...',
      image: '/images/wheels/...',
      quantity: 2,
      unitPrice: { currency: 'PKR', amountMinor: 29999 },
      priceStatus: 'resolved',
      addedAt: 1760000000000,
      updatedAt: 1760000000000
    }
  ],
  updatedAt: 1760000000000
}
```

Legacy unresolved item:

```js
{
  id: 'wheel-1',
  productId: null,
  source: 'legacy',
  name: 'Wheel',
  description: 'A wheel',
  image: '/wheel.png',
  quantity: 2,
  unitPrice: null,
  legacyPrice: '$1,200.50',
  priceStatus: 'unsupported-currency',
  priceStatusDetail: 'USD-prefixed legacy price; not convertible to PKR without an approved rate or authored PKR value'
}
```

Statuses:

| `priceStatus` | Meaning |
|---|---|
| `resolved` | `unitPrice` is valid PKR money |
| `unsupported-currency` | Explicit non-PKR symbol (`$`) |
| `ambiguous-currency` | Numeric price or no currency signal |
| `invalid` | Malformed prefix/grouping/fraction |
| `missing` | No price field |

### 8.4 Legacy adaptation rules

For each v1 item:

1. Preserve all unknown/original fields in the adapted object where safe.
2. Preserve `id` and `name`; never drop an item because its ID is not in the catalog.
3. Try to resolve `id`:
   - If it is a canonical parts ID, set `productId` and `source: 'catalog'`.
   - If it is a legacy alias, set `productId` to the canonical target and `source: 'legacy'` (or `catalog` after resolution, with a note).
   - Otherwise set `productId: null`, `source: 'legacy'`, `unresolvedProduct: true`.
4. Try to parse `price`:
   - Valid `Rs` string → `unitPrice` Money, `priceStatus: 'resolved'`.
   - `$` string → `unitPrice: null`, preserve `legacyPrice`, `priceStatus: 'unsupported-currency'`.
   - Number → `unitPrice: null`, preserve `legacyPrice`, `priceStatus: 'ambiguous-currency'`.
   - Malformed string → `unitPrice: null`, preserve `legacyPrice`, `priceStatus: 'invalid'`.
   - Missing → `unitPrice: null`, `priceStatus: 'missing'`.
5. Normalize quantity to a positive integer as today, but record the original if normalization changes it. Do not re-add or duplicate lines.
6. Do not deduplicate legacy lines by ID during read. Current carts may contain duplicate IDs; silently merging them would change quantities. Deduplicate only on an explicit user action or server merge preview.

### 8.5 Cart totals with unresolved items

The cart totals contract must expose completeness:

```js
{
  subtotal: { currency: 'PKR', amountMinor: 0 },
  shipping: { currency: 'PKR', amountMinor: 0 },
  tax: { currency: 'PKR', amountMinor: 0 },
  total: { currency: 'PKR', amountMinor: 0 },
  complete: false,
  resolvedLineCount: 1,
  unresolvedLineCount: 1,
  unitCount: 3
}
```

Rules:

- Resolved lines contribute exact integer paisa.
- Unresolved lines do not contribute to the PKR subtotal.
- The UI shows the original `legacyPrice` string for unresolved lines and a visible notice such as "1 item needs price review and is not included in the total."
- The user may remove an unresolved line explicitly. It is never removed automatically.
- `complete: false` prevents checkout from proceeding in a future checkout phase.

This avoids both silent reinterpretation and silent deletion. It intentionally changes the current numeric total for `$` fixtures; the old behavior was not a valid PKR total.

### 8.6 Cart identity and matching

- Catalog items use canonical `productId` as `id`.
- Legacy unresolved items keep their original `id`.
- Cart mutations match on `id` exactly, preserving current behavior.
- Add-to-cart always writes canonical IDs and resolved Money.
- If an add-to-cart product matches a legacy alias of the same canonical product, do not silently merge into the legacy line. Present the merge conflict or create a separate canonical line flagged for reconciliation. CP5.1 can defer this edge case to the merge preview; it must not lose either quantity.

### 8.7 Existing cart tests

Tests that must be deliberately changed:

| Test/file | Current expectation | New expectation |
|---|---|---|
| `cartStorage.test.js` round-trip | Writes back to `cart` | Writes to `cart:v2`; legacy `cart` untouched |
| `cartStorage.test.js` invalid/quantity normalization | Reads `cart` | Still reads legacy `cart`, adapts in memory |
| `CartContext.test.jsx` total | `2401` from `$1,200.50` | Legacy USD item is unresolved, excluded from PKR subtotal |
| `AuthContext.test.jsx` fixtures | `$1,200.50`, `$1` | Preserve as unresolved legacy fixtures; assert preservation |
| `AuthModal.test.jsx` cart fixture | `$100` | Preserve; assert no overwrite |
| `App.test.jsx` detail | `$399.00` placeholder | Resolved product PKR price; invalid ID shows not-found |

New tests must explicitly cover the old data rather than deleting it, so compatibility is proven.

---

## 9. Quantity limits and merge behavior

### 9.1 Pure merge contract

Create a pure function (for example in `src/data/cartMerge.js`):

```js
mergeCartLines({
  guestItems,
  customerItems,
  maxQuantityPerItem,
  stockByProductId // optional; only when authoritative inventory exists
}) => {
  items,        // proposed merged items with quantities not exceeding the allowed amount
  conflicts,    // explicit conflict records
  summary       // totals and counts for the visible merge UI
}
```

Rules:

- Inputs are never mutated.
- Merge key is canonical `productId`.
- Legacy/unresolved items are preserved as separate lines with `priceStatus` and cannot be silently discarded.
- Quantity sum = guest quantity + customer quantity.
- If `sum <= maxQuantityPerItem` and stock allows, merged quantity = sum.
- If `sum > maxQuantityPerItem`:
  - `quantity = maxQuantityPerItem` as the proposed allowed amount.
  - `overflowQuantity = sum - maxQuantityPerItem`.
  - conflict `{ type: 'quantity-limit', productId, guestQuantity, customerQuantity, requestedQuantity: sum, allowedQuantity, overflowQuantity }`.
- If authoritative stock exists and `sum > availableQuantity`:
  - `quantity = availableQuantity`.
  - `overflowQuantity = sum - availableQuantity`.
  - conflict `{ type: 'insufficient-stock', requestedQuantity: sum, availableQuantity, overflowQuantity }`.
- If no authoritative inventory exists, stock validation is skipped. Do not invent stock from the placeholder `stockCount: 12`.
- Conflicts are never resolved by silently keeping the larger or smaller quantity. The user must see the summary and confirm or adjust.

### 9.2 Per-item limit value

D14 approves the existence of a per-item limit, but no numeric limit has been supplied. CP5.1 should introduce a single named configuration constant and use it everywhere:

```js
export const MAX_QUANTITY_PER_ITEM = /* owner-approved value */;
```

Until the value is approved:

- Do not hardcode different limits in components.
- Do not silently cap existing legacy quantities.
- Tests use an injected limit so the mechanism is verifiable.
- The implementation plan should not merge/enforce in production UI until the value is set.

### 9.3 Visible merge summary

The future merge UI (CP5.2) must show:

- Guest item count and total.
- Customer item count and total.
- Per-product merged quantity.
- Every conflict with guest quantity, customer quantity, requested total, allowed quantity, and overflow.
- Actions: accept proposed merge, adjust quantities, remove a line, or cancel.
- A final confirmation before commit.
- An idempotency key so a retry does not duplicate quantities.

No conflict may be represented only by a console warning or a silent quantity change.

### 9.4 CP5-M1 and CP5-M2 migration authority

Future server flow:

1. Client authenticates the intended customer.
2. Server issues a short-lived one-time claim capability bound to the anonymous UID and the target customer UID.
3. Server reads the guest cart and customer cart inside a transaction.
4. Server builds a merge preview using the same conflict rules and validates product IDs, currency, quantity limits, and stock.
5. Server returns the preview and conflict summary to the client.
6. User confirms or adjusts.
7. Server commits the merge transaction and marks the claim used.
8. Client updates its local cache only after the server confirms.

Claim record requirements:

```js
{
  claimId,
  anonymousUid,
  targetUid,
  tokenHash,       // never the raw token
  expiresAt,       // short-lived
  usedAt,          // single use
  status: 'issued' | 'preview' | 'committed' | 'expired' | 'cancelled',
  preview,         // server-computed merge proposal and conflicts
  idempotencyKey,
  createdAt,
  updatedAt
}
```

The client must not be able to choose the target UID, rewrite the anonymous UID, reuse a token, or commit a preview it did not receive from the server.

### 9.5 Future Firestore shape

Recommended shape for CP5.2:

```text
carts/{uid} {
  schema: 'dealsonwheels.cart',
  version: 2,
  currency: 'PKR',
  itemCount,
  unitCount,
  updatedAt,
  revision
}

carts/{uid}/items/{productId} {
  productId,
  quantity,
  unitPriceMinor,
  currency: 'PKR',
  nameSnapshot,
  imageSnapshot,
  priceStatus,
  addedAt,
  updatedAt
}

guestClaims/{claimId} {
  anonymousUid,
  targetUid,
  tokenHash,
  expiresAt,
  usedAt,
  status,
  preview,
  idempotencyKey,
  createdAt,
  updatedAt
}
```

Notes:

- Product IDs contain only lowercase letters, digits, and hyphens, so they are safe Firestore document IDs.
- A subcollection avoids a large single cart document and allows per-line transactions.
- The cart document stores display metadata and revision; line documents store canonical money.
- Server validates that `currency === 'PKR'`, `amountMinor` is a safe non-negative integer, `quantity` is an integer within the approved limit, and the product ID exists.
- Orders, if added later, must snapshot the resolved Money and product name; they must not reference live cart line documents as their source of truth.

---

## 10. Exact implementation sequence

Each step is independently reviewable and should be a separate commit in implementation. CP5.1 itself must not begin until the owner resolves the conditions in section 13.

### Step 0 — Freeze the baseline

- Confirm `phase1/foundation` at the expected HEAD.
- Re-run `npm test` and `npm run build`; record the exact counts.
- Do not stage or commit pre-existing CP4/CP4.1/CP5.0 working-tree changes.

### Step 1 — Add money utilities and tests

Files:

- `src/data/money.js` (new)
- `src/data/money.test.js` (new)

Deliverables:

- `PKR` currency constant and exponent.
- Money creation/validation.
- Exact integer add, multiply, sum.
- Half-up percentage helper.
- Strict legacy `Rs` display parser with explicit failure reasons.
- `formatMoney` with `catalog` and `listing` styles.
- Tests for valid values, rounding boundaries, `$` rejection, malformed grouping, unsafe integers, zero paisa, non-zero paisa, and format golden strings.

Acceptance:

- No monetary function in this module uses float multiplication of major units.
- `$` input never produces Money.
- Test output matches the current catalog and listing display strings for all seed/vehicle values.

### Step 2 — Author canonical product records and legacy aliases

Files:

- `src/data/catalog/products.js` (new)
- `src/data/catalog/legacyProductIds.js` (new)
- `src/data/catalog/productIdentity.test.js` (new)

Deliverables:

- 77 explicit records with canonical IDs, category/child IDs, current names/descriptions/images, `originalPriceMinor`, `discountPercent`, rating, reviewCount.
- Explicit fallback records for products whose current names come from `Pro Kit` fallback.
- Literal legacy alias map for all current positional IDs.
- Tests for ID format, global uniqueness, alias coverage, alias target existence, category scoping, and no canonical/alias collision.

Acceptance:

- No product ID is computed from an array index or display name at runtime.
- Every currently displayed product has exactly one canonical record.
- Every current positional ID resolves to exactly one canonical product in the same child.

### Step 3 — Convert the catalog provider and repository

Files:

- `src/data/providers/catalog/staticProvider.js`
- `src/data/catalogRepository.js`
- `src/data/catalogRepository.test.js`

Deliverables:

- `getGeneratedProducts` reads authored records, returns canonical IDs and Money prices.
- `getProductDetail` resolves canonical/alias IDs and returns `null` for unknown or cross-category IDs.
- `resolveProductId` added and scoped.
- No hardcoded `$399.00`.
- Tests updated from positional IDs and strings to canonical IDs and Money; add invalid/unknown/legacy detail tests.

Acceptance:

- Cards keep the same count and content as today.
- Valid canonical and legacy detail URLs resolve to the same product.
- Unknown detail URLs show the safe not-found state.
- The old "any ID is accepted" behavior is no longer asserted.

### Step 4 — Convert vehicle money and lookup

Files:

- `src/data/cars.jsx`
- `src/data/providers/vehicle/staticProvider.js`
- `src/data/vehicleRepository.js`
- `src/data/vehicleRepository.test.js`
- `src/data/inventory.test.js`

Deliverables:

- Add `priceMinor` and `currency: 'PKR'` to each listing.
- Repository exposes normalized `price` Money while preserving exact vehicle lookup.
- Tests pin all nine paisa values and exact route matching (`1` works; `01` and `1abc` fail).

Acceptance:

- Vehicle routes and IDs are unchanged.
- No vehicle price arithmetic uses the formatted string.
- Current listing display strings remain reproducible via `formatMoney(..., 'listing')`.

### Step 5 — Update UI formatting

Files:

- `src/components/CategoryGrid.jsx`
- `src/pages/ProductPage.jsx`
- `src/pages/BuySellPage.jsx`
- `src/pages/BuySellProductPage.jsx`
- `src/pages/CartPage.jsx`
- `src/components/CartDrawer.jsx`
- `src/pages/TradePage.jsx`

Deliverables:

- All price rendering goes through `formatMoney`.
- `ProductPage` uses resolved product price/originalPrice/discount.
- Remove hardcoded `$399.00`, `$499.00`, and `Save 20%`.
- Vehicle filter/sort uses `amountMinor`, not parsed display strings.
- Cart page and drawer use Money totals; preserve current surface behavior where it is not a money bug.
- Trade target price comes from listing data or a single shared Money constant, not a duplicate literal.
- Preserve layout, spacing, colors, typography, and component structure.

Acceptance:

- No JSX renders a raw Money object.
- No `toFixed` or `toLocaleString` is used for money in pages/components.
- Visual snapshots/route tests show the same layout with corrected amounts.

### Step 6 — Add cart v2 schema and legacy adapter

Files:

- `src/data/providers/cart/localStorageProvider.js`
- `src/data/cartStorage.js`
- `src/data/cartStorage.test.js`
- optionally `src/data/cartSchema.js` (new) if shared validation is cleaner

Deliverables:

- `cart:v2` key and versioned schema.
- Legacy `cart` read-only adapter.
- Price statuses and preservation of unknown IDs.
- No writes to legacy `cart` or `cart:handoff`.
- Tests for dual-key precedence, no overwrite, no deletion, `Rs` conversion, `$`/numeric/malformed preservation, quantity normalization, and save failure.

Acceptance:

- Loading legacy data never mutates storage.
- A first mutation writes only `cart:v2`.
- The legacy value remains byte-for-byte recoverable.
- Unresolved lines are visible and excluded from PKR totals with an explicit notice.

### Step 7 — Update cart context and totals

Files:

- `src/context/CartContext.jsx`
- `src/context/CartContext.test.jsx`
- `src/context/AuthContext.test.jsx` (fixtures/assertions as needed)
- `src/components/AuthModal.test.jsx` (fixtures/assertions as needed)

Deliverables:

- Add-to-cart writes canonical product ID and Money snapshot.
- `cartCount` unchanged (unit sum).
- Add `cartTotals` with subtotal/shipping/tax/total, completeness, resolved/unresolved counts.
- Preserve `cartTotal` only if a compatibility shim is needed for consumers; otherwise migrate consumers in the same step.
- Update test fixtures to prove legacy `$` items are preserved but unresolved.
- Add tests for quantity limit injection, overflow preservation, and no silent merge.

Acceptance:

- No cart arithmetic parses a price string.
- No unresolved item is dropped.
- Totals are exact integer paisa.
- Legacy tests either assert preservation or are explicitly replaced with documented new contracts.

### Step 8 — Add pure merge/limit logic

Files:

- `src/data/cartMerge.js` (new)
- `src/data/cartMerge.test.js` (new)

Deliverables:

- Pure merge function with conflict records.
- Quantity-limit and stock conflicts.
- Overflow preservation.
- Summary counts/totals.
- Tests for empty carts, disjoint products, overlapping products, limit overflow, stock shortage, unresolved items, idempotency, and input immutability.

Acceptance:

- No input array is mutated.
- No quantity is silently capped or discarded.
- Conflict output contains enough data for the CP5.2 visible summary.

### Step 9 — Wire route and regression tests

Files:

- `src/App.test.jsx`
- any route/component tests affected by detail behavior

Deliverables:

- Canonical detail route renders the correct product and PKR price.
- Legacy alias detail route resolves the same product.
- Unknown product route renders not-found.
- Vehicle routes still render current prices.
- Cart route still renders correctly with empty, resolved, and unresolved carts.

### Step 10 — Documentation and CP5.2 handoff

Files:

- `docs/architecture/PHASE2-CP5.1-PRODUCT-AND-MONEY-IMPLEMENTATION-PLAN.md` (this report)
- a CP5.1 implementation evidence report after implementation
- CP5.2 migration prerequisites

Deliverables:

- Record final test/build/lint results.
- Record the approved per-item limit, tax/shipping decisions, and display-style decision.
- Publish the Firestore/claim prerequisites for CP5.2.

---

## 11. Test strategy

### 11.1 Unit tests

**Money**

- Valid PKR money creation.
- Reject missing currency, non-PKR, negative, fractional, `NaN`, `Infinity`, unsafe integer.
- Exact addition, multiplication by integer quantity, summation.
- Half-up rounding at `.5` paisa and below/above boundaries.
- Parser accepts `Rs299.99`, `Rs 32,20,000`, `Rs1,26,00,000`, `Rs0.01`.
- Parser rejects `$399.00`, `Rs$1,200.50`, `1,200.50` without currency, `Rs1,2,3`, `Rs1.234`, negative values, empty strings.
- Formatter golden strings for all 6 parts seeds and all 9 vehicles.
- Formatter preserves non-zero paisa in listing style rather than dropping it.

**Product identity**

- All 77 canonical IDs match the allowed format.
- All canonical IDs are unique.
- Aliases cover exactly the current positional set.
- Every alias target exists and belongs to the same child.
- No canonical ID equals an alias.
- Reordering the authored records does not change any ID.
- Unknown/cross-category/malformed IDs return `null`.
- Vehicle exact-ID lookup remains unchanged.

**Cart schema**

- v2 round-trip preserves canonical items and Money.
- Legacy v1 `Rs` items convert exactly.
- `$`, numeric, malformed, and missing prices remain unresolved and preserved.
- Unknown IDs remain preserved.
- Duplicate legacy IDs are not silently merged on read.
- Save failure leaves both keys intact.
- Load never writes.

**Merge**

- Overlap sums quantities.
- Limit overflow produces allowed + overflow + conflict.
- Stock shortage produces allowed + overflow + conflict.
- Unresolved items are preserved and reported.
- Inputs are not mutated.
- Repeated merge with the same idempotency key is stable.

### 11.2 Repository tests

- Category/child access unchanged.
- Generated product count/content preserved except for IDs and Money.
- Detail resolves canonical and legacy alias.
- Detail rejects invalid IDs instead of returning the placeholder.
- Vehicle repository exposes Money and preserves exact lookup.
- Provider composition remains the only selection point.

### 11.3 Component/integration tests

- Child category grid renders canonical prices through the formatter.
- Product detail renders the selected product’s PKR price and original price.
- Legacy alias route renders the same product.
- Invalid route shows "Product not found".
- Vehicle marketplace/detail preserve current display strings and routes.
- Cart page and drawer render resolved totals and unresolved notices.
- Add to cart from card and detail uses canonical ID.
- Legacy cart fixture remains visible and is not overwritten.

### 11.4 Regression gates

- `npm test` passes with the updated test count.
- `npm run build` succeeds.
- `npm run lint` does not increase the existing 33 errors / 2 warnings; touched files should not add new errors.
- No snapshot or route test silently accepts a `$` amount in a PKR surface.
- No test asserts `localStorage['cart']` receives a v2 write.
- No test asserts silent quantity truncation.

---

## 12. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Authoring 77 records changes displayed content accidentally | Medium | Medium | Snapshot current 77 generated outputs in a characterization test before migration; require exact parity except ID/Money type |
| Fallback products are overlooked | Medium | Medium | Include every current rendered slot, including `Pro Kit` fallbacks, in the alias coverage test |
| Legacy `$` cart totals change | High | Medium | Preserve items, show unresolved notice, document behavior change; do not pretend old float total was PKR |
| Users expect old arbitrary product URLs to keep working | Medium | Medium | Alias all real generated IDs; unknown IDs fail safely; document the intentional removal of the placeholder fallback |
| Product detail shows different content than before | High | Medium | Intentional data correction; preserve layout; update tests; owner review of a route before merge |
| Display style unification changes vehicle or parts appearance | Medium | Low | Keep `catalog` and `listing` formatter styles; unify only after design approval |
| Tax/shipping policy is invented | Medium | High | Keep current 10% display only as existing behavior; do not add checkout; require D2 before persistence/orders |
| Per-item limit value is guessed | Medium | Medium | Inject the limit; do not enforce a production value until approved |
| Firestore document IDs reject a product ID | Low | High | Restrict IDs to lowercase letters, digits, and hyphens; test against Firestore-safe grammar |
| Merge implementation loses overflow | Medium | High | Pure function with explicit `overflowQuantity` and conflicts; UI confirmation; server transaction; tests |
| Guest handoff is damaged | Low | High | Do not rewrite `cart:handoff` in CP5.1; adapt at recovery; keep existing clear guard |
| Money conversion reintroduces floats | Medium | High | Author paisa integers; test no `parseFloat`/`toFixed` in domain code; formatter only at the view boundary |
| Existing tests are "fixed" by deleting coverage | Medium | High | Replace assertions with explicit new contracts; preserve legacy fixture tests |

---

## 13. Unresolved technical questions and conditions

These require an owner or content decision before the corresponding implementation step. They do not reopen D1/D4/D5/D11/D14 or CP5-M1/M2/M5.

1. **Per-item quantity limit value.** D14 approves a limit but no number is recorded. What is the limit? CP5.1 can implement an injected constant, but production enforcement needs the value.
2. **Tax policy.** The cart page currently applies 10%; the drawer does not. Is 10% approved, and should tax appear consistently in the drawer and cart page? Until resolved, CP5.1 preserves current surfaces and does not create orders.
3. **Shipping policy.** The detail page says free shipping over `$100`. What is the PKR threshold, or should the copy become currency-neutral? Do not invent a threshold.
4. **Legacy USD cart items.** Confirm the proposed policy: preserve `$` items as unresolved, exclude them from PKR totals, show a visible review notice, and never auto-remove them. Alternative policies would require an approved USD-to-PKR rate or an approved legacy-only USD display, neither of which is in the approved decisions.
5. **Product detail content.** Confirm that valid product routes should now show the selected product’s real name/price (still within the existing layout), replacing the generic child-category placeholder and `$399.00`.
6. **Unknown product URL behavior.** Confirm that unknown product IDs should show the safe not-found state instead of the current universal placeholder under a valid child category.
7. **Display style.** Confirm whether CP5.1 preserves the two current display styles (`Rs299.99` catalog and `Rs 32,20,000` listing) or unifies them. The recommended approach is to preserve both initially.
8. **Trade target card.** `TradePage` hardcodes Toyota Raize and `Rs 63,84,000` and ignores `/trade/:id`. Should CP5.1 link it to listing `2`, or leave it untouched as a known placeholder until the trade flow is redesigned?
9. **Review content.** The product detail page shows headphone reviews for car parts. Should CP5.1 leave this placeholder content untouched (recommended to avoid scope creep), or remove it?
10. **Inventory authority.** No authoritative inventory exists. D14's stock validation must remain dormant until an inventory source is approved. Confirm that `stockCount: 12` is placeholder data and must not be treated as stock.

---

## 14. Read-only attestation

This checkpoint verified Git state, inspected catalog/vehicle/cart/money paths, and wrote only this report. It did not:

- modify application source or tests;
- modify dependencies or lockfiles;
- write to Firestore or the Firebase Console;
- modify Security Rules or Cloud Functions;
- delete or migrate `localStorage`;
- commit, push, merge, stage, or deploy;
- read or print secrets or environment-variable values.

**Final verdict: READY WITH CONDITIONS.**
