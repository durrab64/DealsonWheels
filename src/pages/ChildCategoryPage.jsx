import React, { useState, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ChevronRight, Grid3x3, List } from 'lucide-react';
import CategoryGrid from '../components/CategoryGrid';
import {
    getCategory,
    getChildCategory,
    getGeneratedProducts
} from '../data/catalogRepository';
import { useCart } from '../context/CartContext';
import { useManagedProducts } from '../hooks/useManagedProducts';
import { toCustomerSummary } from '../data/providers/catalog/managedProvider';

// Generated product data and images live in the catalog repository.

const ChildCategoryPage = () => {
    const { type, childId } = useParams();
    const categoryData = getCategory(type);
    const childItem = getChildCategory(type, childId);

    const { addToCart } = useCart();

    // Admin-managed Firestore products (CP12). Static products always win on
    // ID collision, and a Firestore failure never hides the static catalog.
    const { managedProducts, managedError } = useManagedProducts();

    // Static products from the catalog repository, plus managed products that
    // belong to this category/child and are normalized to the summary shape.
    const productItems = useMemo(() => {
        const staticItems = getGeneratedProducts(type, childId);
        const managedItems = managedProducts
            .filter((p) => p.categoryId === type && p.childId === childId)
            .map((p) => toCustomerSummary(p, childItem));
        return [...staticItems, ...managedItems];
    }, [type, childId, managedProducts, childItem]);

    const [viewMode, setViewMode] = useState('grid');
    const [sortOption, setSortOption] = useState('featured');
    const [isSortOpen, setIsSortOpen] = useState(false);

    // Sort items
    const sortedItems = useMemo(() => {
        let sorted = [...productItems];
        if (sortOption === 'name-asc') {
            sorted.sort((a, b) => a.name.localeCompare(b.name));
        } else if (sortOption === 'name-desc') {
            sorted.sort((a, b) => b.name.localeCompare(a.name));
        } else if (sortOption === 'price-asc') {
            sorted.sort((a, b) => (a.price?.amountMinor ?? 0) - (b.price?.amountMinor ?? 0));
        } else if (sortOption === 'price-desc') {
            sorted.sort((a, b) => (b.price?.amountMinor ?? 0) - (a.price?.amountMinor ?? 0));
        }
        return sorted;
    }, [productItems, sortOption]);

    // All hooks run before this point so hook order stays stable across route changes.
    if (!childItem) {
        return <div className="p-8 text-center text-white">Category not found</div>;
    }

    const sortOptions = [
        { id: 'featured', label: 'Featured' },
        { id: 'name-asc', label: 'Name (A-Z)' },
        { id: 'name-desc', label: 'Name (Z-A)' },
        { id: 'price-asc', label: 'Price: Low to High' },
        { id: 'price-desc', label: 'Price: High to Low' }
    ];

    // Get hero image
    const heroImage = childItem.image || '';

    return (
        <div className="min-h-screen bg-black text-white" >
            {/* Hero Section */}
            < div className="category-hero" >
                <div className="category-hero-bg" style={{ backgroundImage: `url(${heroImage})` }} />
                <div className="category-hero-overlay" />

                <div className="container relative z-10">
                    {/* Location Badge (Breadcrumb) */}
                    <div className="location-badge-wrapper">
                        <div className="location-badge">
                            <div className="location-dot"></div>
                            <Link to="/" className="location-link">Home</Link>
                            <ChevronRight size={14} className="location-separator" />
                            <Link to={`/category/${type}`} className="location-link">{categoryData.title}</Link>
                            <ChevronRight size={14} className="location-separator" />
                            <span className="location-current">{childItem.name}</span>
                        </div>
                    </div>

                    {/* Hero Content */}
                    <div className="category-hero-content">
                        <h1 className="category-hero-title">{childItem.name}</h1>
                        <p className="category-hero-desc">{childItem.description}</p>

                        {/* Action Bar */}
                        <div className="category-actions-bar">
                            <div className="flex items-center gap-6">
                                <button className="action-btn">
                                    <span className="font-medium">Filter</span>
                                </button>

                                {/* Sort Dropdown */}
                                <div className="relative">
                                    <button
                                        className="action-btn"
                                        onClick={() => setIsSortOpen(!isSortOpen)}
                                        onBlur={() => setTimeout(() => setIsSortOpen(false), 200)}
                                    >
                                        <span className="font-medium">Sort By: {sortOptions.find(o => o.id === sortOption)?.label}</span>
                                        <ChevronRight size={16} className={`transition-transform ${isSortOpen ? 'rotate-90' : ''}`} />
                                    </button>

                                    {isSortOpen && (
                                        <div className="sort-dropdown">
                                            {sortOptions.map(option => (
                                                <button
                                                    key={option.id}
                                                    className={`sort-option ${sortOption === option.id ? 'active' : ''}`}
                                                    onClick={() => {
                                                        setSortOption(option.id);
                                                        setIsSortOpen(false);
                                                    }}
                                                >
                                                    {option.label}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="view-toggle">
                                <button
                                    onClick={() => setViewMode('grid')}
                                    className={`view-toggle-btn ${viewMode === 'grid' ? 'active' : ''}`}
                                    aria-label="Grid view"
                                >
                                    <Grid3x3 size={20} />
                                </button>
                                <button
                                    onClick={() => setViewMode('list')}
                                    className={`view-toggle-btn ${viewMode === 'list' ? 'active' : ''}`}
                                    aria-label="List view"
                                >
                                    <List size={20} />
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            </div >

            {/* Main Content */}
            < div className="category-content" >
                <div className="container">
                    {managedError && (
                        <p className="text-amber-400 text-sm mb-4" role="status">
                            Some products could not be loaded. Showing the standard catalog.
                        </p>
                    )}
                    <CategoryGrid
                        items={sortedItems}
                        title=""
                        description=""
                        viewMode={viewMode}
                        onAddToCart={addToCart}
                    />
                </div>
            </div >
        </div >
    );
};

export default ChildCategoryPage;
