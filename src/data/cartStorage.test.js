vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({})),
}));

vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(() => ({})),
  signInAnonymously: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  signOut: vi.fn(() => Promise.resolve()),
  linkWithCredential: vi.fn(),
  EmailAuthProvider: { credential: vi.fn() },
  onAuthStateChanged: vi.fn(),
  sendPasswordResetEmail: vi.fn(() => Promise.resolve()),
}));

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CART_STORAGE_KEY,
  V2_CART_STORAGE_KEY,
  GUEST_HANDOFF_KEY,
  GUEST_HANDOFF_SCHEMA,
  GUEST_HANDOFF_VERSION,
  HANDOFF_CLEAR_GUARD,
  HANDOFF_STATE,
  HANDOFF_STATUS,
  loadCartItems,
  saveCartItems,
  prepareGuestHandoff,
  bindGuestHandoffToUid,
  getGuestHandoffStatus,
  recoverGuestHandoff,
  isValidGuestHandoff,
  clearGuestHandoff,
} from './cartStorage'

const resolvedWheel = {
  id: 'parts-wheels-forged-alloy-wheels-18',
  name: 'Forged Alloy Wheels 18"',
  price: { currency: 'PKR', amountMinor: 29999 },
  image: '/wheel.png',
  description: 'A wheel',
  source: 'catalog',
  productId: 'parts-wheels-forged-alloy-wheels-18',
  priceStatus: 'resolved',
}

const unresolvedWheel = {
  id: 'wheel-1',
  name: 'Wheel',
  price: '$1,200.50',
  image: '/wheel.png',
  description: 'A wheel',
}

const v2Items = [{ ...resolvedWheel, quantity: 2 }]
const v2Record = (items = v2Items) => ({
  schema: 'dealsonwheels.cart',
  version: 2,
  currency: 'PKR',
  items,
  updatedAt: 1000,
})

const storeV2 = (record) =>
  localStorage.setItem(V2_CART_STORAGE_KEY, JSON.stringify(record))

const storeLegacyCart = (items) =>
  localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items))

const readV2 = () => JSON.parse(localStorage.getItem(V2_CART_STORAGE_KEY))

const boundRecord = (overrides = {}) => ({
  schema: GUEST_HANDOFF_SCHEMA,
  version: GUEST_HANDOFF_VERSION,
  state: HANDOFF_STATE.BOUND,
  firebaseUid: 'anon-1',
  identityType: 'anonymous',
  items: [{ ...unresolvedWheel, quantity: 2 }],
  source: 'guest',
  createdAt: 1000,
  updatedAt: 1000,
  ...overrides,
})

const storeHandoff = (record) =>
  localStorage.setItem(GUEST_HANDOFF_KEY, JSON.stringify(record))

const readHandoff = () => JSON.parse(localStorage.getItem(GUEST_HANDOFF_KEY))

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('cartStorage v2 canonical cart', () => {
  it('uses the canonical cart:v2 key', () => {
    expect(V2_CART_STORAGE_KEY).toBe('cart:v2')
  })

  it('starts empty when nothing is stored', async () => {
    expect(await loadCartItems()).toEqual([])
  })

  it('round-trips a v2 cart to cart:v2 without touching the legacy cart key', async () => {
    expect(await saveCartItems(v2Items)).toBe(true)
    expect(readV2()).toMatchObject({
      schema: 'dealsonwheels.cart',
      version: 2,
      currency: 'PKR',
      items: v2Items,
    })
    expect(await loadCartItems()).toEqual(v2Items)
    expect(localStorage.getItem(CART_STORAGE_KEY)).toBeNull()
  })

  it('treats cart:v2 as authoritative when both keys exist', async () => {
    storeLegacyCart([{ ...unresolvedWheel, quantity: 9 }])
    storeV2(v2Record())

    expect(await loadCartItems()).toEqual(v2Items)
  })

  it('returns an empty array for a non-object v2 record', async () => {
    localStorage.setItem(V2_CART_STORAGE_KEY, JSON.stringify({ id: 'not-a-cart' }))
    expect(await loadCartItems()).toEqual([])
  })

  it('does not fall back to legacy data when v2 is present but invalid', async () => {
    storeLegacyCart([{ ...unresolvedWheel, quantity: 1 }])
    localStorage.setItem(V2_CART_STORAGE_KEY, '{not valid json')

    expect(await loadCartItems()).toEqual([])
  })

  it('normalizes quantities on v2 load', async () => {
    storeV2(v2Record([{ ...resolvedWheel, quantity: 2.9 }]))
    expect((await loadCartItems())[0].quantity).toBe(2)
  })

  it('reports save failures without throwing', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })

    expect(await saveCartItems([resolvedWheel])).toBe(false)
    expect(consoleError).toHaveBeenCalledWith(
      'Error saving cart to localStorage',
      expect.any(Error)
    )
  })
})

describe('cartStorage legacy cart read compatibility', () => {
  it('adapts legacy v1 items in memory without writing to cart:v2', async () => {
    storeLegacyCart([{ ...unresolvedWheel, quantity: 2 }])

    const items = await loadCartItems()

    expect(items).toHaveLength(1)
    expect(items[0].id).toBe('wheel-1')
    expect(items[0].source).toBe('legacy')
    expect(items[0].productId).toBeNull()
    expect(items[0].priceStatus).toBe('unsupported-currency')
    expect(items[0].legacyPrice).toBe('$1,200.50')
    expect(items[0].unitPrice).toBeNull()
    // The legacy cart key must remain intact and cart:v2 must not be written.
    expect(localStorage.getItem(CART_STORAGE_KEY)).not.toBeNull()
    expect(localStorage.getItem(V2_CART_STORAGE_KEY)).toBeNull()
  })

  it('resolves legacy items with an explicit Rs price', async () => {
    storeLegacyCart([{ ...resolvedWheel, id: 'parts-wheels-forged-alloy-wheels-18', price: 'Rs299.99', quantity: 1 }])

    const items = await loadCartItems()
    expect(items[0].priceStatus).toBe('resolved')
    expect(items[0].unitPrice).toEqual({ currency: 'PKR', amountMinor: 29999 })
  })

  it('keeps numeric legacy prices ambiguous and preserved', async () => {
    storeLegacyCart([{ ...unresolvedWheel, price: 399.99, quantity: 1 }])

    const items = await loadCartItems()
    expect(items[0].priceStatus).toBe('ambiguous-currency')
    expect(items[0].legacyPrice).toBe('399.99')
    expect(items[0].unitPrice).toBeNull()
    expect(items[0].name).toBe('Wheel')
  })

  it('keeps malformed legacy prices invalid and preserved', async () => {
    storeLegacyCart([{ ...unresolvedWheel, price: 'Rs$1,200.50', quantity: 1 }])

    const items = await loadCartItems()
    expect(items[0].priceStatus).toBe('invalid')
    expect(items[0].legacyPrice).toBe('Rs$1,200.50')
    expect(items[0].unitPrice).toBeNull()
  })

  it('filters invalid entries and normalizes quantities on legacy load', async () => {
    localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify([
        { id: 'ok', name: 'Valid', price: 'Rs10', quantity: 2.9 },
        { id: 'missing-name', price: '$1', quantity: 1 },
        null,
        'not-an-item',
        { id: 'bad-quantity', name: 'Bad quantity', quantity: '2' },
        { id: 'zero-quantity', name: 'Zero quantity', quantity: 0 },
      ])
    )

    expect(await loadCartItems()).toEqual([
      expect.objectContaining({ id: 'ok', quantity: 2, priceStatus: 'resolved' }),
      expect.objectContaining({ id: 'bad-quantity', quantity: 1 }),
      expect.objectContaining({ id: 'zero-quantity', quantity: 1 }),
    ])
  })

  it('returns an empty array for a non-array legacy value', async () => {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify({ id: 'not-an-array' }))
    expect(await loadCartItems()).toEqual([])
  })

  it('recovers from malformed legacy JSON and returns an empty array', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    localStorage.setItem(CART_STORAGE_KEY, '{not valid json')
    expect(await loadCartItems()).toEqual([])
    expect(consoleError).not.toHaveBeenCalled()
  })
})

describe('guest cart handoff', () => {
  it('exposes a distinct handoff key', () => {
    expect(GUEST_HANDOFF_KEY).toBe('cart:handoff')
  })

  it('writes a versioned pending handoff record before authentication', () => {
    const items = [{ ...unresolvedWheel, quantity: 2 }]
    expect(prepareGuestHandoff(items)).toBe(true)

    const handoff = readHandoff()
    expect(handoff.schema).toBe(GUEST_HANDOFF_SCHEMA)
    expect(handoff.version).toBe(GUEST_HANDOFF_VERSION)
    expect(handoff.state).toBe(HANDOFF_STATE.PENDING)
    expect(handoff.firebaseUid).toBeNull()
    expect(handoff.identityType).toBeNull()
    expect(handoff.items).toEqual(items)
    expect(handoff.source).toBe('guest')
    expect(handoff.createdAt).toBeGreaterThan(0)
    expect(handoff.updatedAt).toBeGreaterThan(0)
  })

  it('does not overwrite the active cart key', () => {
    prepareGuestHandoff([{ ...unresolvedWheel, quantity: 2 }])

    expect(localStorage.getItem(CART_STORAGE_KEY)).toBeNull()
    expect(localStorage.getItem(GUEST_HANDOFF_KEY)).not.toBeNull()
  })

  it('binds a pending handoff to the anonymous Firebase UID', () => {
    prepareGuestHandoff([{ ...unresolvedWheel, quantity: 2 }])

    expect(bindGuestHandoffToUid('anon-1', 'anonymous')).toBe(true)

    const handoff = readHandoff()
    expect(handoff.state).toBe(HANDOFF_STATE.BOUND)
    expect(handoff.firebaseUid).toBe('anon-1')
    expect(handoff.identityType).toBe('anonymous')
    expect(handoff.items).toEqual([{ ...unresolvedWheel, quantity: 2 }])
  })

  it('never rebinds a handoff to a different UID', () => {
    storeHandoff(boundRecord({ firebaseUid: 'anon-1' }))

    expect(bindGuestHandoffToUid('cust-2', 'customer')).toBe(false)

    const handoff = readHandoff()
    expect(handoff.firebaseUid).toBe('anon-1')
    expect(handoff.identityType).toBe('anonymous')
  })

  it('treats binding to the same UID as idempotent', () => {
    storeHandoff(boundRecord({ firebaseUid: 'anon-1' }))

    expect(bindGuestHandoffToUid('anon-1', 'anonymous')).toBe(true)
    expect(readHandoff()).toEqual(boundRecord({ firebaseUid: 'anon-1' }))
  })

  it('preserves an existing UID binding when updating items', () => {
    storeHandoff(boundRecord({ firebaseUid: 'anon-1' }))
    const nextItems = [{ ...unresolvedWheel, quantity: 5 }]

    expect(prepareGuestHandoff(nextItems)).toBe(true)

    const handoff = readHandoff()
    expect(handoff.state).toBe(HANDOFF_STATE.BOUND)
    expect(handoff.firebaseUid).toBe('anon-1')
    expect(handoff.identityType).toBe('anonymous')
    expect(handoff.items).toEqual(nextItems)
    expect(handoff.createdAt).toBe(1000)
  })

  it('reports no handoff when nothing is stored', () => {
    const status = getGuestHandoffStatus('anon-1')

    expect(status.status).toBe(HANDOFF_STATUS.NONE)
    expect(status.recoverable).toBe(false)
    expect(status.reason).toBe('no-handoff')
    expect(recoverGuestHandoff('anon-1')).toBeNull()
  })

  it('never recovers an unclaimed pending handoff', () => {
    prepareGuestHandoff([{ ...unresolvedWheel, quantity: 2 }])

    const status = getGuestHandoffStatus('anon-1')
    expect(status.status).toBe(HANDOFF_STATE.PENDING)
    expect(status.recoverable).toBe(false)
    expect(status.reason).toBe('unclaimed-handoff')
    expect(status.itemCount).toBe(1)
    expect(recoverGuestHandoff('anon-1')).toBeNull()
  })

  it('recovers a UID-bound handoff for the matching identity', () => {
    storeHandoff(boundRecord({ firebaseUid: 'anon-1' }))

    const status = getGuestHandoffStatus('anon-1')
    expect(status.status).toBe(HANDOFF_STATE.BOUND)
    expect(status.recoverable).toBe(true)
    expect(status.itemCount).toBe(1)
    expect(recoverGuestHandoff('anon-1')).toEqual([
      { ...unresolvedWheel, quantity: 2 },
    ])
  })

  it('refuses recovery for a mismatched UID', () => {
    storeHandoff(boundRecord({ firebaseUid: 'anon-1' }))

    const status = getGuestHandoffStatus('cust-2')
    expect(status.status).toBe(HANDOFF_STATUS.MISMATCH)
    expect(status.recoverable).toBe(false)
    expect(status.reason).toBe('uid-mismatch')
    expect(recoverGuestHandoff('cust-2')).toBeNull()
  })

  it('refuses recovery without an authenticated identity', () => {
    storeHandoff(boundRecord({ firebaseUid: 'anon-1' }))

    const status = getGuestHandoffStatus(null)
    expect(status.recoverable).toBe(false)
    expect(status.reason).toBe('no-authenticated-identity')
    expect(recoverGuestHandoff(null)).toBeNull()
  })

  it('does not clear the handoff record on recovery', () => {
    storeHandoff(boundRecord({ firebaseUid: 'anon-1' }))

    recoverGuestHandoff('anon-1')

    expect(localStorage.getItem(GUEST_HANDOFF_KEY)).not.toBeNull()
    expect(readHandoff()).toEqual(boundRecord({ firebaseUid: 'anon-1' }))
  })

  it('rejects invalid, unsupported and legacy records', () => {
    localStorage.setItem(GUEST_HANDOFF_KEY, '{not valid json')
    expect(getGuestHandoffStatus('anon-1').status).toBe(HANDOFF_STATUS.INVALID)
    expect(getGuestHandoffStatus('anon-1').reason).toBe('invalid-handoff')
    expect(recoverGuestHandoff('anon-1')).toBeNull()

    storeHandoff(boundRecord({ items: 'not-an-array' }))
    expect(getGuestHandoffStatus('anon-1').status).toBe(HANDOFF_STATUS.INVALID)

    storeHandoff(boundRecord({ version: 999 }))
    expect(getGuestHandoffStatus('anon-1').status).toBe(HANDOFF_STATUS.INVALID)

    storeHandoff({ items: [{ ...unresolvedWheel }], timestamp: Date.now(), source: 'guest' })
    expect(getGuestHandoffStatus('anon-1').status).toBe(HANDOFF_STATUS.INVALID)
    expect(isValidGuestHandoff({ items: [{ ...unresolvedWheel }] })).toBe(false)
  })

  it('fails safely without overwriting the active cart', () => {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify([{ ...unresolvedWheel, quantity: 2 }]))
    localStorage.setItem(GUEST_HANDOFF_KEY, '{not valid json')

    expect(recoverGuestHandoff('anon-1')).toBeNull()
    expect(JSON.parse(localStorage.getItem(CART_STORAGE_KEY))).toEqual([
      { ...unresolvedWheel, quantity: 2 },
    ])
  })

  it('refuses to clear without the verified-migration guard', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    storeHandoff(boundRecord())

    expect(clearGuestHandoff()).toBe(false)
    expect(clearGuestHandoff('anything-else')).toBe(false)
    expect(localStorage.getItem(GUEST_HANDOFF_KEY)).not.toBeNull()
    expect(warn).toHaveBeenCalled()
  })

  it('clears only with the verified-migration guard', () => {
    storeHandoff(boundRecord())

    expect(clearGuestHandoff(HANDOFF_CLEAR_GUARD)).toBe(true)
    expect(localStorage.getItem(GUEST_HANDOFF_KEY)).toBeNull()
  })

  it('handles storage errors gracefully on write', () => {
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })

    expect(prepareGuestHandoff([{ ...unresolvedWheel, quantity: 2 }])).toBe(false)
    spy.mockRestore()
  })

  it('handles storage errors gracefully on read', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('unavailable')
    })

    expect(getGuestHandoffStatus('anon-1').reason).toBe('storage-unavailable')
    expect(recoverGuestHandoff('anon-1')).toBeNull()
    expect(prepareGuestHandoff([{ ...unresolvedWheel, quantity: 2 }])).toBe(false)
    spy.mockRestore()
  })
})
