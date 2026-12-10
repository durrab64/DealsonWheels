/**
 * LocalStorage cart persistence provider.
 *
 * Implements the cart persistence contract for the canonical `cart:v2` key
 * using JSON encoding. The legacy `cart` key remains available as a read-only
 * migration source; this provider never writes to it.
 *
 * The persisted v2 shape is a versioned wrapper object:
 *   {
 *     schema: 'dealsonwheels.cart',
 *     version: 2,
 *     currency: 'PKR',
 *     items: Array<object>,
 *     updatedAt: number
 *   }
 *
 * Provider contract:
 *   CART_STORAGE_KEY: 'cart'            (legacy, read-only)
 *   V2_CART_STORAGE_KEY: 'cart:v2'      (canonical, new writes)
 *   loadCartItems(): Array<object>
 *   saveCartItems(items: Array<object>): boolean
 */

export const CART_STORAGE_KEY = 'cart';

export const V2_CART_STORAGE_KEY = 'cart:v2';

const normalizeQuantity = (quantity) => {
    if (
        typeof quantity === 'number' &&
        Number.isFinite(quantity) &&
        quantity > 0
    ) {
        return Math.floor(quantity);
    }
    return 1;
};

const isValidV2Cart = (value) =>
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    value.schema === 'dealsonwheels.cart' &&
    value.version === 2 &&
    Array.isArray(value.items);

/**
 * Read the canonical cart from `cart:v2`.
 *
 * Returns the items array when a valid v2 record is present, otherwise an
 * empty array. The legacy `cart` key is not read here.
 */
const loadCartItems = () => {
    try {
        const savedCart = localStorage.getItem(V2_CART_STORAGE_KEY);
        if (!savedCart) return [];
        const parsed = JSON.parse(savedCart);
        if (!isValidV2Cart(parsed)) return [];
        return parsed.items.map((item) => ({
            ...item,
            quantity: normalizeQuantity(item.quantity),
        }));
    } catch (error) {
        console.error('Error reading cart from localStorage', error);
        return [];
    }
};

/**
 * Persist the cart to the canonical `cart:v2` key only.
 *
 * The legacy `cart` key is never written or truncated.
 *
 * @param {Array<object>} items
 * @returns {boolean} true when the write succeeded, false when it failed.
 */
const saveCartItems = (items) => {
    try {
        if (!Array.isArray(items)) return false;
        localStorage.setItem(
            V2_CART_STORAGE_KEY,
            JSON.stringify({
                schema: 'dealsonwheels.cart',
                version: 2,
                currency: 'PKR',
                items: items.map((item) => ({
                    ...item,
                    quantity: normalizeQuantity(item.quantity),
                })),
                updatedAt: Date.now(),
            })
        );
        return true;
    } catch (error) {
        console.error('Error saving cart to localStorage', error);
        return false;
    }
};

export const cartProvider = {
    CART_STORAGE_KEY,
    V2_CART_STORAGE_KEY,
    loadCartItems,
    saveCartItems,
};
