import { describe, expect, it } from 'vitest'
import { tradeInventory } from './cars.jsx'
import { getVehicleById, getVehicleListings, getVehicleListing } from './vehicleRepository'

const paisaById = {
  1: 322000000,
  2: 638400000,
  3: 425600000,
  4: 355600000,
  5: 658000000,
  6: 728000000,
  7: 1260000000,
  8: 1876000000,
  9: 688800000,
}

describe('vehicleRepository listings', () => {
  it('returns the existing inventory array unchanged', () => {
    const listings = getVehicleListings()

    expect(listings).toBe(tradeInventory)
    expect(listings).toHaveLength(tradeInventory.length)
    expect(listings[0]).toEqual(tradeInventory[0])
  })

  it('every listing carries an explicit PKR currency and integer paisa', () => {
    for (const listing of tradeInventory) {
      expect(listing.currency).toBe('PKR')
      expect(Number.isSafeInteger(listing.priceMinor)).toBe(true)
      expect(listing.priceMinor).toBe(paisaById[listing.id])
    }
  })
})

describe('vehicleRepository lookup', () => {
  it('returns a listing by its exact string id', () => {
    expect(getVehicleById('1')).toMatchObject({
      id: 1,
      name: 'SUZUKI ALTO VXR',
      price: 'Rs 32,20,000',
    })
  })

  it.each(['999', '1abc', '01', ''])(
    'returns undefined for invalid id %j',
    (id) => {
      expect(getVehicleById(id)).toBeUndefined()
    }
  )
})

describe('vehicleRepository normalized listing', () => {
  it('returns a listing whose price is a PKR money object', () => {
    const listing = getVehicleListing('2')

    expect(listing).toMatchObject({
      id: 2,
      name: 'Toyota Raize 2020',
    })
    expect(listing.price).toEqual({
      currency: 'PKR',
      amountMinor: 638400000,
    })
    // The authored display string is preserved alongside the money value.
    expect(listing.priceMinor).toBe(638400000)
    expect(listing.currency).toBe('PKR')
  })

  it('returns undefined for an invalid id', () => {
    expect(getVehicleListing('999')).toBeUndefined()
    expect(getVehicleListing('01')).toBeUndefined()
  })
})
