import { describe, expect, it } from 'vitest';
import {
    getCategory,
    getCategoryEntries,
    getChildCategory,
    getGeneratedProducts,
    resolveProductId,
    getProductDetail,
} from '../catalogRepository';
import { products, productsById, productIds } from './products';
import { legacyProductIdAliases } from './legacyProductIds';

const ID_FORMAT = /^parts-[a-z0-9]+(?:-[a-z0-9]+)*$/;

describe('catalog products', () => {
    it('exposes exactly 77 products', () => {
        expect(products).toHaveLength(77);
        expect(productIds).toHaveLength(77);
    });

    it('all ids match the canonical format and are globally unique', () => {
        for (const id of productIds) {
            expect(ID_FORMAT.test(id)).toBe(true);
        }
        expect(new Set(productIds).size).toBe(productIds.length);
    });

    it('every product has an integer paisa price and explicit PKR currency', () => {
        for (const product of products) {
            expect(product.currency).toBe('PKR');
            expect(Number.isSafeInteger(product.priceMinor)).toBe(true);
            expect(product.priceMinor).toBeGreaterThanOrEqual(0);
            expect(Number.isSafeInteger(product.originalPriceMinor)).toBe(true);
        }
    });

    it('productsById indexes every product by id', () => {
        for (const product of products) {
            expect(productsById[product.id]).toBe(product);
        }
    });

    it('ids do not depend on array order', () => {
        const byId = new Map(products.map((p) => [p.id, p]));
        const shuffled = [...products].reverse();
        for (const product of shuffled) {
            expect(byId.get(product.id)).toBe(product);
        }
    });
});

describe('legacy aliases', () => {
    it('covers exactly the 77 positional ids the old generator produced', () => {
        const expected = new Set();
        const childCounts = {
            wheels: 6,
            bumpers: 6,
            headlights: 6,
            taillights: 6,
            wraps: 6,
            spoilers: 6,
            seats: 6,
            steering: 5,
            lighting: 6,
            mats: 5,
            audio: 5,
            screens: 5,
            dashcams: 4,
            tuning: 5,
        };
        for (const [child, count] of Object.entries(childCounts)) {
            for (let i = 0; i < count; i++) {
                expected.add(`${child}-product-${i}`);
            }
        }
        expect(Object.keys(legacyProductIdAliases).sort()).toEqual(
            [...expected].sort()
        );
        expect(Object.keys(legacyProductIdAliases)).toHaveLength(77);
    });

    it('every alias target is a canonical product in the same child category', () => {
        const childByCanonicalId = new Map();
        for (const product of products) {
            childByCanonicalId.set(product.id, product.childId);
        }
        for (const [legacy, canonical] of Object.entries(
            legacyProductIdAliases
        )) {
            const [child] = legacy.split('-', 1);
            expect(productsById[canonical]).toBeDefined();
            expect(childByCanonicalId.get(canonical)).toBe(child);
            expect(canonical).not.toBe(legacy);
        }
    });

    it('no canonical id equals a legacy alias', () => {
        const canonicalSet = new Set(productIds);
        for (const legacy of Object.keys(legacyProductIdAliases)) {
            expect(canonicalSet.has(legacy)).toBe(false);
        }
    });
});

describe('catalogRepository product resolution', () => {
    it('resolves canonical ids scoped to their child category', () => {
        const resolved = resolveProductId(
            'exterior',
            'wheels',
            'parts-wheels-forged-alloy-wheels-18'
        );
        expect(resolved).toEqual({
            productId: 'parts-wheels-forged-alloy-wheels-18',
            canonical: true,
            legacyAlias: false,
        });
    });

    it('resolves legacy aliases scoped to their child category', () => {
        const resolved = resolveProductId(
            'exterior',
            'wheels',
            'wheels-product-0'
        );
        expect(resolved).toEqual({
            productId: 'parts-wheels-forged-alloy-wheels-18',
            canonical: false,
            legacyAlias: true,
        });
    });

    it('rejects a legacy alias under a different child category', () => {
        expect(
            resolveProductId('interior', 'seats', 'wheels-product-0')
        ).toBeNull();
    });

    it('rejects unknown, malformed and empty ids', () => {
        expect(resolveProductId('exterior', 'wheels', 'does-not-exist')).toBeNull();
        expect(resolveProductId('exterior', 'wheels', '')).toBeNull();
        expect(resolveProductId('exterior', 'wheels', null)).toBeNull();
        expect(resolveProductId('not-a-category', 'wheels', 'wheels-product-0')).toBeNull();
    });

    it('getGeneratedProducts returns canonical ids and Money prices', () => {
        const products = getGeneratedProducts('exterior', 'wheels');
        expect(products).toHaveLength(6);
        expect(products[0].id).toBe('parts-wheels-forged-alloy-wheels-18');
        expect(products[0].price).toEqual({
            currency: 'PKR',
            amountMinor: 29999,
        });
        expect(products[0].originalPrice).toEqual({
            currency: 'PKR',
            amountMinor: 39999,
        });
    });

    it('getProductDetail resolves the actual product by canonical id', () => {
        const detail = getProductDetail(
            'exterior',
            'wheels',
            'parts-wheels-forged-alloy-wheels-18'
        );
        expect(detail).not.toBeNull();
        expect(detail.id).toBe('parts-wheels-forged-alloy-wheels-18');
        expect(detail.name).toBe('Forged Alloy Wheels 18"');
        expect(detail.price).toEqual({ currency: 'PKR', amountMinor: 29999 });
        expect(detail.originalPrice).toEqual({
            currency: 'PKR',
            amountMinor: 39999,
        });
        expect(detail.discount).toBe(25);
    });

    it('getProductDetail resolves the same product through a legacy alias', () => {
        const canonical = getProductDetail(
            'exterior',
            'wheels',
            'parts-wheels-forged-alloy-wheels-18'
        );
        const alias = getProductDetail('exterior', 'wheels', 'wheels-product-0');
        expect(alias.id).toBe(canonical.id);
        expect(alias.name).toBe(canonical.name);
    });

    it('getProductDetail returns null for an unknown product id', () => {
        expect(
            getProductDetail('exterior', 'wheels', 'this-product-does-not-exist')
        ).toBeNull();
        expect(
            getProductDetail('exterior', 'wheels', 'wheels-product-999')
        ).toBeNull();
    });

    it('getProductDetail returns null for an unknown child category', () => {
        expect(
            getProductDetail('exterior', 'not-a-child', 'wheels-product-0')
        ).toBeNull();
    });
});

describe('catalogRepository category access is unchanged', () => {
    it('exposes authored categories in order', () => {
        expect(getCategoryEntries().map(([type]) => type)).toEqual([
            'exterior',
            'interior',
            'tech',
        ]);
    });

    it('returns a known child category and undefined otherwise', () => {
        expect(getChildCategory('exterior', 'wheels')).toBe(
            getCategory('exterior').items.find((item) => item.id === 'wheels')
        );
        expect(getChildCategory('exterior', 'not-a-child')).toBeUndefined();
    });
});
