import { describe, expect, it } from 'vitest';
import { categories } from './categories.jsx'
import {
  getCategory,
  getCategoryEntries,
  getChildCategory,
  getGeneratedProducts,
  getProductDetail,
  resolveProductId,
} from './catalogRepository'
import { productsById } from './catalog/products'
import { legacyProductIdAliases } from './catalog/legacyProductIds'

describe('catalogRepository category access', () => {
  it('exposes the authored categories in their existing order', () => {
    expect(getCategoryEntries()).toEqual(Object.entries(categories))
    expect(getCategoryEntries().map(([type]) => type)).toEqual([
      'exterior',
      'interior',
      'tech',
    ])
  })

  it('returns a known category and undefined for an unknown one', () => {
    expect(getCategory('exterior')).toBe(categories.exterior)
    expect(getCategory('not-a-real-category')).toBeUndefined()
  })

  it('returns a child category scoped to its parent and undefined otherwise', () => {
    expect(getChildCategory('exterior', 'wheels')).toBe(
      categories.exterior.items.find((item) => item.id === 'wheels')
    )
    expect(getChildCategory('exterior', 'not-a-child')).toBeUndefined()
    expect(getChildCategory('not-a-category', 'wheels')).toBeUndefined()
  })
})

describe('catalogRepository canonical parts products', () => {
  it('returns authored products with stable canonical ids and PKR money', () => {
    const products = getGeneratedProducts('exterior', 'wheels')

    expect(products).toHaveLength(6)
    expect(products[0]).toEqual({
      id: 'parts-wheels-forged-alloy-wheels-18',
      name: 'Forged Alloy Wheels 18"',
      description: 'Lightweight forged aluminum construction with premium finish',
      image: '/images/wheels/chrome_racing_rim_black.png',
      icon: categories.exterior.items.find((item) => item.id === 'wheels').icon,
      originalPrice: { currency: 'PKR', amountMinor: 39999 },
      price: { currency: 'PKR', amountMinor: 29999 },
      discount: 25,
      rating: 4.8,
      reviewCount: 234,
    })
    expect(products.map((product) => product.id)).toEqual(
      products
        .filter((product) => product.id.startsWith('parts-wheels-'))
        .map((product) => product.id)
    )
  })

  it('is deterministic across calls', () => {
    expect(getGeneratedProducts('interior', 'seats')).toEqual(
      getGeneratedProducts('interior', 'seats')
    )
  })

  it('keeps the fallback naming for categories with fewer descriptions', () => {
    // The authored taillights data has six images but five descriptions.
    const products = getGeneratedProducts('exterior', 'taillights')

    expect(products).toHaveLength(6)
    expect(products[5].name).toBe('Taillights Pro Kit 6')
  })

  it('returns no generated products for an unknown child category', () => {
    expect(getGeneratedProducts('exterior', 'not-a-child')).toEqual([])
    expect(getGeneratedProducts('not-a-category', 'wheels')).toEqual([])
  })
})

describe('catalogRepository product detail', () => {
  it('returns the actual product for a canonical id', () => {
    const detail = getProductDetail(
      'exterior',
      'wheels',
      'parts-wheels-forged-alloy-wheels-18'
    )
    const product = productsById['parts-wheels-forged-alloy-wheels-18']

    expect(detail).toMatchObject({
      id: product.id,
      name: product.name,
      description: product.description,
      price: { currency: 'PKR', amountMinor: product.priceMinor },
      originalPrice: { currency: 'PKR', amountMinor: product.originalPriceMinor },
      discount: product.discountPercent,
      rating: product.rating,
      reviews: product.reviewCount,
      image: product.image,
      categoryTitle: 'Exterior',
      childName: 'Wheels & Rims',
    })
  })

  it('returns the same product through an explicit legacy alias', () => {
    const canonical = getProductDetail(
      'exterior',
      'wheels',
      'parts-wheels-forged-alloy-wheels-18'
    )
    const alias = getProductDetail('exterior', 'wheels', 'wheels-product-0')

    expect(alias).not.toBeNull()
    expect(alias.id).toBe(canonical.id)
    expect(alias.name).toBe(canonical.name)
    expect(alias.price).toEqual(canonical.price)
  })

  it('returns null for an unknown product id instead of a placeholder', () => {
    expect(
      getProductDetail(
        'exterior',
        'wheels',
        'this-product-does-not-exist'
      )
    ).toBeNull()
    expect(
      getProductDetail('exterior', 'wheels', 'wheels-product-999')
    ).toBeNull()
  })

  it('returns null for a legacy alias under a different child', () => {
    expect(
      getProductDetail('interior', 'seats', 'wheels-product-0')
    ).toBeNull()
  })

  it('returns null for an unknown child category', () => {
    expect(
      getProductDetail('exterior', 'not-a-child', 'anything')
    ).toBeNull()
  })

  it('resolveProductId characterizes canonical and legacy resolution', () => {
    expect(resolveProductId('exterior', 'wheels', 'wheels-product-0')).toEqual({
      productId: 'parts-wheels-forged-alloy-wheels-18',
      canonical: false,
      legacyAlias: true,
    })
    expect(resolveProductId('exterior', 'wheels', 'does-not-exist')).toBeNull()
  })

  it('every legacy alias resolves through getProductDetail', () => {
    for (const [legacy, canonical] of Object.entries(
      legacyProductIdAliases
    )) {
      const [child] = legacy.split('-', 1)
      const category = Object.entries(categories).find(
        ([, cat]) => cat.items.some((item) => item.id === child)
      )[0]
      const detail = getProductDetail(category, child, legacy)
      expect(detail).not.toBeNull()
      expect(detail.id).toBe(canonical)
    }
  })
})
