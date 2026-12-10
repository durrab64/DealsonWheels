/**
 * Customer-facing managed product loader.
 *
 * Loads Firestore-managed products (admin catalog, CP11) once and merges them
 * with the static catalog at the page level. Static products always win on ID
 * collision, so admin-managed duplicates can never shadow canonical products
 * or hijack their routes.
 *
 * Usage:
 *   const { managedProducts, managedError, managedLoading } = useManagedProducts();
 */

import { useEffect, useState } from 'react';
import { getManagedProducts } from '../data/providers/catalog/managedProvider';
import { productsById as staticProductsById } from '../data/catalog/products';

export const useManagedProducts = () => {
    const [managedProducts, setManagedProducts] = useState([]);
    const [managedError, setManagedError] = useState(null);
    const [managedLoading, setManagedLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;

        getManagedProducts()
            .then(({ products, error }) => {
                if (cancelled) return;
                // Static IDs win: a managed product that collides with a
                // canonical static product is dropped, never rendered twice.
                const withoutCollisions = products.filter(
                    (product) => !staticProductsById[product.id]
                );
                setManagedProducts(withoutCollisions);
                setManagedError(error);
            })
            .catch((error) => {
                if (!cancelled) setManagedError(error);
            })
            .finally(() => {
                if (!cancelled) setManagedLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, []);

    return { managedProducts, managedError, managedLoading };
};

export default useManagedProducts;
