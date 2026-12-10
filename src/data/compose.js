/**
 * Composition layer for data providers.
 *
 * Wires domain-specific providers to the repository modules. This is the
 * single selection point for backing implementations. Catalog and vehicles
 * use static authored data; the cart provider is selected by
 * `VITE_CART_PROVIDER`:
 *
 *   - `mock`   → mock async provider (localStorage-backed, deterministic;
 *                used by the automated test suite and offline development)
 *   - unset    → real Firestore provider (CP5.2B), backed by the deployed
 *                CP5.3 Security Rules on `carts/{uid}`
 *
 * Provider selection is explicit and centralized here so repository consumers
 * and UI components never touch a backing implementation directly.
 */

import { catalogProvider } from './providers/catalog/staticProvider.js';
import { vehicleProvider } from './providers/vehicle/staticProvider.js';
import { cartProvider as mockCartProvider } from './providers/cart/mockAsyncProvider.js';
import { cartProvider as firestoreCartProvider } from './providers/cart/firestoreProvider.js';
import { authProvider } from './providers/auth/firebaseAuthProvider.js';

export const CART_PROVIDER_MODE =
    import.meta.env.VITE_CART_PROVIDER === 'mock' ? 'mock' : 'firestore';

const cartProvider =
    CART_PROVIDER_MODE === 'mock' ? mockCartProvider : firestoreCartProvider;

export { catalogProvider, vehicleProvider, cartProvider, authProvider };
