/**
 * Tests for the mock asynchronous cart provider (CP5.2A).
 *
 * Verifies the promise-based contract, simulated latency, localStorage
 * backing (v2 authoritative, legacy v1 fallback), per-line operations,
 * and the no-op subscribe stub. No Firestore reads or writes occur.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import {
    cartProvider,
    setSimulatedLatency,
    CART_STORAGE_KEY,
    V2_CART_STORAGE_KEY,
} from './mockAsyncProvider'

const v2Item = {
    id: 'parts-wheels-forged-alloy-wheels-18',
    name: 'Forged Alloy Wheels 18"',
    price: { currency: 'PKR', amountMinor: 29999 },
    source: 'catalog',
    productId: 'parts-wheels-forged-alloy-wheels-18',
    priceStatus: 'resolved',
    quantity: 2,
}

const legacyItem = {
    id: 'wheel-1',
    name: 'Wheel',
    price: '$1,200.50',
    quantity: 2,
}

const writeV2 = (items) =>
    localStorage.setItem(
        V2_CART_STORAGE_KEY,
        JSON.stringify({ schema: 'dealsonwheels.cart', version: 2, currency: 'PKR', items, updatedAt: 1000 })
    )

const writeLegacy = (items) =>
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items))

const readV2 = () => JSON.parse(localStorage.getItem(V2_CART_STORAGE_KEY))

beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
    setSimulatedLatency(0)
})

afterEach(() => {
    localStorage.clear()
})

describe('mock async provider contract', () => {
    it('exposes the storage key constants', () => {
        expect(CART_STORAGE_KEY).toBe('cart')
        expect(V2_CART_STORAGE_KEY).toBe('cart:v2')
    })

    it('exposes all provider methods', () => {
        expect(typeof cartProvider.loadCartItems).toBe('function')
        expect(typeof cartProvider.saveCartItems).toBe('function')
        expect(typeof cartProvider.addOrUpdateCartLine).toBe('function')
        expect(typeof cartProvider.removeCartLine).toBe('function')
        expect(typeof cartProvider.clearCartLines).toBe('function')
        expect(typeof cartProvider.subscribeToCart).toBe('function')
    })

    it('loadCartItems returns a promise', () => {
        const result = cartProvider.loadCartItems()
        expect(result).toBeInstanceOf(Promise)
    })

    it('saveCartItems returns a promise', () => {
        const result = cartProvider.saveCartItems([])
        expect(result).toBeInstanceOf(Promise)
    })
})

describe('mock async provider loadCartItems', () => {
    it('returns an empty array when nothing is stored', async () => {
        const items = await cartProvider.loadCartItems()
        expect(items).toEqual([])
    })

    it('loads v2 items from localStorage', async () => {
        writeV2([v2Item])
        const items = await cartProvider.loadCartItems()
        expect(items).toHaveLength(1)
        expect(items[0]).toMatchObject({ id: v2Item.id, name: v2Item.name })
    })

    it('treats v2 as authoritative when both keys exist', async () => {
        writeLegacy([legacyItem])
        writeV2([v2Item])
        const items = await cartProvider.loadCartItems()
        expect(items).toHaveLength(1)
        expect(items[0].id).toBe('parts-wheels-forged-alloy-wheels-18')
        expect(localStorage.getItem(CART_STORAGE_KEY)).not.toBeNull()
    })

    it('falls back to legacy cart and adapts items when v2 is absent', async () => {
        writeLegacy([legacyItem])
        const items = await cartProvider.loadCartItems()
        expect(items).toHaveLength(1)
        expect(items[0].id).toBe('wheel-1')
        expect(items[0].source).toBe('legacy')
        expect(items[0].priceStatus).toBe('unsupported-currency')
        expect(items[0].legacyPrice).toBe('$1,200.50')
        expect(localStorage.getItem(V2_CART_STORAGE_KEY)).toBeNull()
    })

    it('returns an empty array for invalid v2 JSON', async () => {
        localStorage.setItem(V2_CART_STORAGE_KEY, '{not valid json')
        const items = await cartProvider.loadCartItems()
        expect(items).toEqual([])
    })

    it('respects the simulated latency setting', async () => {
        setSimulatedLatency(20)
        const start = Date.now()
        await cartProvider.loadCartItems()
        const elapsed = Date.now() - start
        expect(elapsed).toBeGreaterThanOrEqual(15)
    })
})

describe('mock async provider saveCartItems', () => {
    it('writes to cart:v2 and returns true', async () => {
        const result = await cartProvider.saveCartItems([v2Item])
        expect(result).toBe(true)
        expect(readV2()).toMatchObject({
            schema: 'dealsonwheels.cart',
            version: 2,
            currency: 'PKR',
            items: [expect.objectContaining({ id: v2Item.id })],
        })
        // Legacy cart key is never written
        expect(localStorage.getItem(CART_STORAGE_KEY)).toBeNull()
    })

    it('normalizes quantities on write', async () => {
        await cartProvider.saveCartItems([{ ...v2Item, quantity: 2.9 }])
        expect(readV2().items[0].quantity).toBe(2)
    })

    it('returns false on storage failure', async () => {
        const spy = vi
            .spyOn(Storage.prototype, 'setItem')
            .mockImplementation(() => {
                throw new Error('quota exceeded')
            })
        const result = await cartProvider.saveCartItems([v2Item])
        expect(result).toBe(false)
        spy.mockRestore()
    })
})

describe('mock async provider per-line operations', () => {
    it('addOrUpdateCartLine adds a new line', async () => {
        const result = await cartProvider.addOrUpdateCartLine(
            'anon-1',
            'parts-wheels-forged-alloy-wheels-18',
            v2Item
        )
        expect(result).toBe(true)
        expect(readV2().items).toHaveLength(1)
    })

    it('addOrUpdateCartLine updates an existing line', async () => {
        writeV2([v2Item])
        await cartProvider.addOrUpdateCartLine('parts-wheels-forged-alloy-wheels-18', {
            ...v2Item,
            quantity: 5,
        })
        expect(readV2().items).toHaveLength(1)
        expect(readV2().items[0].quantity).toBe(5)
    })

    it('removeCartLine removes the matching line', async () => {
        writeV2([v2Item, { ...v2Item, id: 'other-product', name: 'Other' }])
        await cartProvider.removeCartLine('parts-wheels-forged-alloy-wheels-18')
        expect(readV2().items).toHaveLength(1)
        expect(readV2().items[0].id).toBe('other-product')
    })

    it('clearCartLines removes all lines', async () => {
        writeV2([v2Item])
        await cartProvider.clearCartLines()
        expect(readV2().items).toEqual([])
    })
})

describe('mock async provider subscribeToCart', () => {
    it('invokes the callback immediately and returns an unsubscribe function', () => {
        const cb = vi.fn()
        const unsubscribe = cartProvider.subscribeToCart(cb)
        expect(cb).toHaveBeenCalled()
        expect(typeof unsubscribe).toBe('function')
        unsubscribe()
    })
})
