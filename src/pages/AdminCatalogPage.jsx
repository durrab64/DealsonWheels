import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { getFirestore, collection, getDocs, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { app } from '../firebase/config.js';
import { productsById as staticProductsById } from '../data/catalog/products';
import { invalidateManagedProductsCache } from '../data/providers/catalog/managedProvider';
import { filterAdminProducts, paginate, ADMIN_PAGE_SIZE } from '../data/adminCatalogFilters';
import SafeImage from '../components/SafeImage';
import ConfirmDialog from '../components/ConfirmDialog';
import './AdminCatalogPage.css';

const db = getFirestore(app);

const CATEGORIES = ['exterior', 'interior', 'tech'];
const CHILDREN = {
  exterior: ['wheels', 'bumpers', 'headlights', 'taillights', 'wraps', 'spoilers'],
  interior: ['seats', 'steering', 'lighting', 'mats'],
  tech: ['audio', 'screens', 'dashcams', 'tuning'],
};

const AdminCatalogPage = () => {
  const { user, isLoading } = useAuth();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    id: '',
    name: '',
    description: '',
    categoryId: 'exterior',
    childId: 'wheels',
    priceMinor: '',
    currency: 'PKR',
    image: '',
  });
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Client-side filter + pagination (CP13).
  const filtered = filterAdminProducts(products, search);
  const { items: pageItems, page: currentPage, totalPages, totalItems } = paginate(filtered, page);
  const pageOffset = (currentPage - 1) * ADMIN_PAGE_SIZE;

  const isAdmin = user?.admin === true || user?.token?.admin === true;

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    fetchProducts();
  }, [user, isAdmin]);

  const fetchProducts = async () => {
    setLoading(true);
    setError(null);
    try {
      const snap = await getDocs(collection(db, 'products'));
      setProducts(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (err) {
      setError(err.message || 'Failed to load products');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setFormError(null);

    // Validation
    if (!form.id.trim()) { setFormError('Product ID is required'); return; }
    if (!form.name.trim()) { setFormError('Product name is required'); return; }
    const price = parseInt(form.priceMinor, 10);
    if (!Number.isInteger(price) || price < 0) { setFormError('Price must be a non-negative integer (paisa)'); return; }
    if (!CATEGORIES.includes(form.categoryId)) { setFormError('Invalid category'); return; }
    if (!CHILDREN[form.categoryId]?.includes(form.childId)) { setFormError('Invalid child category'); return; }

    // Check duplicate ID (only for new products)
    if (!editingId && products.some(p => p.id === form.id)) {
      setFormError('Product ID already exists');
      return;
    }

    // Reject collisions with canonical static catalog IDs: managed products
    // must never shadow or duplicate static products (CP12).
    if (!editingId && staticProductsById[form.id]) {
      setFormError('Product ID collides with an existing catalog product');
      return;
    }

    setSaving(true);
    try {
      const productData = {
        id: form.id,
        name: form.name.trim(),
        description: form.description.trim(),
        categoryId: form.categoryId,
        childId: form.childId,
        priceMinor: price,
        currency: 'PKR',
        image: form.image.trim() || null,
        updatedAt: new Date().toISOString(),
      };
      if (!editingId) {
        productData.createdAt = new Date().toISOString();
      }
      await setDoc(doc(db, 'products', form.id), productData);
      invalidateManagedProductsCache();
      setShowForm(false);
      setEditingId(null);
      resetForm();
      await fetchProducts();
    } catch (err) {
      setFormError(err.message || 'Failed to save product');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (product) => {
    setForm({
      id: product.id,
      name: product.name || '',
      description: product.description || '',
      categoryId: product.categoryId || 'exterior',
      childId: product.childId || 'wheels',
      priceMinor: String(product.priceMinor || ''),
      currency: 'PKR',
      image: product.image || '',
    });
    setEditingId(product.id);
    setShowForm(true);
    setFormError(null);
  };

  const handleDelete = (productId) => {
    setDeleteTarget(productId);
  };

  const performDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'products', deleteTarget));
      invalidateManagedProductsCache();
      setDeleteTarget(null);
      await fetchProducts();
    } catch (err) {
      setError(err.message || 'Failed to delete product');
    } finally {
      setDeleting(false);
    }
  };

  const resetForm = () => {
    setForm({ id: '', name: '', description: '', categoryId: 'exterior', childId: 'wheels', priceMinor: '', currency: 'PKR', image: '' });
    setEditingId(null);
    setFormError(null);
  };

  if (isLoading) {
    return (
      <div className="admin-catalog-page admin-page">
        <h1>Admin Catalog</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-catalog-page admin-page">
        <h1>Admin Catalog</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-catalog-page admin-page">
        <h1>Admin Catalog</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-catalog-page admin-page">
        <h1>Admin Catalog</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-catalog-page admin-page">
        <h1>Admin Catalog</h1>
        <p className="error" role="alert">{error}</p>
        <button onClick={fetchProducts}>Retry</button>
      </div>
    );
  }

  return (
    <div className="admin-catalog-page admin-page">
      <h1>Admin Catalog</h1>

      <button onClick={() => { resetForm(); setShowForm(true); }} className="add-product-btn">
        Add Product
      </button>

      {showForm && (
        <form className="product-form" onSubmit={handleSave}>
          <h2>{editingId ? 'Edit Product' : 'New Product'}</h2>
          {formError && <div className="form-error">{formError}</div>}

          <div className="form-group">
            <label>Product ID *</label>
            <input value={form.id} onChange={e => setForm({ ...form, id: e.target.value })} disabled={!!editingId || saving} />
          </div>
          <div className="form-group">
            <label>Name *</label>
            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} disabled={saving} />
          </div>
          <div className="form-group">
            <label>Description</label>
            <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} disabled={saving} />
          </div>
          <div className="form-group">
            <label>Category *</label>
            <select value={form.categoryId} onChange={e => setForm({ ...form, categoryId: e.target.value, childId: CHILDREN[e.target.value]?.[0] || '' })} disabled={saving}>
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>Child Category *</label>
            <select value={form.childId} onChange={e => setForm({ ...form, childId: e.target.value })} disabled={saving}>
              {(CHILDREN[form.categoryId] || []).map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label>Price (paisa) *</label>
            <input type="number" value={form.priceMinor} onChange={e => setForm({ ...form, priceMinor: e.target.value })} disabled={saving} min="0" />
          </div>
          <div className="form-group">
            <label>Image URL</label>
            <input value={form.image} onChange={e => setForm({ ...form, image: e.target.value })} disabled={saving} />
          </div>

          <div className="form-actions">
            <button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save'}</button>
            <button type="button" onClick={() => { setShowForm(false); resetForm(); }} disabled={saving}>Cancel</button>
          </div>
        </form>
      )}

      <div className="catalog-search-bar">
        <label htmlFor="catalog-search">Search products</label>
        <input
          id="catalog-search"
          type="search"
          placeholder="Search by ID, name, category..."
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <span className="catalog-search-count" aria-live="polite">
          {totalItems} {totalItems === 1 ? 'product' : 'products'}
        </span>
      </div>

      {products.length === 0 ? (
        <p>No products found.</p>
      ) : filtered.length === 0 ? (
        <p>No products match "{search}".</p>
      ) : (
        <>
        <div className="table-scroll">
        <table className="products-table">
          <thead>
            <tr>
              <th>Image</th>
              <th>ID</th>
              <th>Name</th>
              <th>Category</th>
              <th>Price (paisa)</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map(p => (
              <tr key={p.id}>
                <td>
                  <SafeImage
                    src={p.image}
                    alt={p.name}
                    fallbackIconSize={14}
                    style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: '6px' }}
                  />
                </td>
                <td>{p.id}</td>
                <td>{p.name}</td>
                <td>{p.categoryId}/{p.childId}</td>
                <td>{p.priceMinor}</td>
                <td>
                  <button onClick={() => handleEdit(p)}>Edit</button>
                  <button onClick={() => handleDelete(p.id)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>

        <nav className="catalog-pagination" aria-label="Catalog pages">
          <button
            type="button"
            onClick={() => setPage(currentPage - 1)}
            disabled={currentPage <= 1}
          >
            Previous
          </button>
          <span aria-live="polite">
            Page {currentPage} of {totalPages} (showing {pageOffset + 1}–
            {pageOffset + pageItems.length} of {totalItems})
          </span>
          <button
            type="button"
            onClick={() => setPage(currentPage + 1)}
            disabled={currentPage >= totalPages}
          >
            Next
          </button>
        </nav>
        </>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete product?"
        message={deleteTarget ? `Product ${deleteTarget} will be permanently removed from the managed catalog. This cannot be undone.` : ''}
        confirmLabel="Delete"
        danger
        busy={deleting}
        onConfirm={performDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default AdminCatalogPage;
