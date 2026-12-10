/**
 * Static vehicle data provider.
 *
 * Implements the vehicle provider contract using the authored static data
 * in `cars.jsx`. `cars.jsx` remains the source of truth. This provider only
 * exposes the lookup shapes the marketplace pages already use; it does not
 * add, filter, sort or modify listings.
 *
 * Provider contract:
 *   getVehicleListings(): Array<object>
 *   getVehicleById(id: string): object | undefined
 *   getVehicleListing(id: string): object | undefined
 */

import { tradeInventory } from '../../cars.jsx';

/**
 * Return the existing vehicle listing array.
 *
 * The same authored array reference is returned so consumers that depend on
 * its identity (for example `useMemo` dependencies) keep their current
 * behavior.
 *
 * @returns {Array<object>}
 */
const getVehicleListings = () => tradeInventory;

/**
 * Find a listing by route id.
 *
 * Matches the existing page behavior exactly: string comparison against the
 * stored id, so numeric ids are matched and values such as "01" are not.
 *
 * @param {string} id
 * @returns {object | undefined}
 */
const getVehicleById = (id) =>
    tradeInventory.find(item => String(item.id) === id);

/**
 * Return a listing with its price normalized to a PKR money object.
 *
 * The returned object is a copy; the authored listing and its `price`
 * display string are unchanged. `price` is replaced with
 * `{ currency: 'PKR', amountMinor }`.
 *
 * @param {string} id
 * @returns {object | undefined}
 */
const getVehicleListing = (id) => {
    const listing = tradeInventory.find(item => String(item.id) === id);
    if (!listing) return undefined;

    return {
        ...listing,
        price: {
            currency: listing.currency || 'PKR',
            amountMinor: listing.priceMinor,
        },
    };
};

export const vehicleProvider = {
    getVehicleListings,
    getVehicleById,
    getVehicleListing,
};
