// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { products as clientProducts } from './products.js';
const require = createRequire(import.meta.url);

describe('Catalog parity: client vs server', () => {
  it('has the same number of products', () => {
    // Server catalog is CommonJS; load via require in node
    const serverCatalog = require('../../../functions/src/catalog.js');
    expect(serverCatalog.products.length).toBe(clientProducts.length);
  });

  it('has matching product IDs', () => {
    const serverCatalog = require('../../../functions/src/catalog.js');
    const clientIds = clientProducts.map((p) => p.id).sort();
    const serverIds = serverCatalog.products.map((p) => p.id).sort();
    expect(serverIds).toEqual(clientIds);
  });

  it('has matching prices and names', () => {
    const serverCatalog = require('../../../functions/src/catalog.js');
    const serverById = Object.fromEntries(serverCatalog.products.map((p) => [p.id, p]));
    for (const cp of clientProducts) {
      const sp = serverById[cp.id];
      expect(sp).toBeTruthy();
      expect(sp.name).toBe(cp.name);
      expect(sp.priceMinor).toBe(cp.priceMinor);
      expect(sp.currency).toBe(cp.currency);
    }
  });
});
