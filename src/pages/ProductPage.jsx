import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ChevronRight, ShoppingCart, Check, Package } from 'lucide-react';
import { motion } from 'framer-motion';
import { getProductDetail, getCategory, getChildCategory } from '../data/catalogRepository';
import { useCart } from '../context/CartContext';
import { formatMoney } from '../data/money';
import { useManagedProducts } from '../hooks/useManagedProducts';
import SafeImage from '../components/SafeImage';
import { getImageDims } from '../utils/imageDims';
import { UNAVAILABLE_MANAGED_MESSAGE } from '../data/cartAvailability';

// Specification keys and feature lines that are unverified claims rather than
// catalog facts. They are hidden at the presentation layer only; the catalog
// provider data itself is untouched (CP18.2).
const UNVERIFIED_SPEC_KEYS = new Set(['Warranty', 'Origin']);
const UNVERIFIED_FEATURE_PATTERN = /warranty/i;

const ProductPage = () => {
    const { type, childId, productId } = useParams();
    const { addToCart } = useCart();
    const [activeTab, setActiveTab] = useState('specifications');

    useEffect(() => {
        window.scrollTo(0, 0);
    }, [type, childId, productId]);

    // Static catalog resolution (synchronous, never flashes not-found).
    const staticProduct = useMemo(
        () => getProductDetail(type, childId, productId),
        [type, childId, productId]
    );

    // Managed (Firestore) products (CP12): only consulted when the static
    // catalog has no record for this ID.
    const { managedProducts, managedLoading } = useManagedProducts();
    const managedProduct = useMemo(
        () =>
            !staticProduct && !managedLoading
                ? managedProducts.find(
                      (p) => p.id === productId && p.categoryId === type && p.childId === childId
                  ) || null
                : null,
        [staticProduct, managedProducts, managedLoading, productId, type, childId]
    );

    const product = staticProduct || (managedProduct
        ? {
              id: managedProduct.id,
              name: managedProduct.name,
              description: managedProduct.description,
              price: { currency: managedProduct.currency, amountMinor: managedProduct.priceMinor },
              originalPrice: { currency: managedProduct.currency, amountMinor: managedProduct.originalPriceMinor },
              discount: managedProduct.discountPercent,
              rating: null,
              reviews: null,
              reviewCount: null,
              image: managedProduct.image,
              categoryTitle: getCategory(type)?.title,
              childName: getChildCategory(type, childId)?.name,
              specifications: {},
              features: [],
              managed: true,
          }
        : null);

    if (!product) {
        // Do not flash not-found while the managed catalog is still loading.
        if (managedLoading) {
            return (
                <div className="min-h-screen bg-black text-white flex items-center justify-center">
                    <p>Loading product...</p>
                </div>
            );
        }
        return (
            <div className="min-h-screen bg-black text-white flex items-center justify-center">
                <p>Product not found</p>
            </div>
        );
    }

    const handleAddToCart = () => {
        if (product) {
            addToCart(product);
            // setIsCartOpen(true); // Removed as per user request
        }
    };

    return (
        <div className="min-h-screen bg-black text-white">
            {/* Hero Section */}
            <div className="category-hero">
                <div className="category-hero-bg" style={product.image ? { backgroundImage: `url(${product.image})` } : undefined} />
                <div className="category-hero-overlay" />

                <div className="container relative z-10">
                    {/* Breadcrumb */}
                    <div className="location-badge-wrapper">
                        <div className="location-badge">
                            <div className="location-dot"></div>
                            <Link to="/" className="location-link">Home</Link>
                            <ChevronRight size={14} className="location-separator" />
                            <Link to={`/category/${type}`} className="location-link">{product.categoryTitle}</Link>
                            <ChevronRight size={14} className="location-separator" />
                            <Link to={`/category/${type}/${childId}`} className="location-link">{product.childName}</Link>
                            <ChevronRight size={14} className="location-separator" />
                            <span className="location-current">{product.name}</span>
                        </div>
                    </div>

                    {/* Hero Content */}
                    <div className="category-hero-content">
                        <h1 className="category-hero-title">{product.name}</h1>
                        <p className="category-hero-desc">{product.description}</p>
                    </div>
                </div>
            </div>

            {/* Product Details - Horizontal Card */}
            <div className="category-content">
                <div className="container">
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.5 }}
                        className="product-horizontal-card"
                    >
                        {/* Left: Product Image */}
                        <div className="product-horizontal-image">
                            <SafeImage
                                src={product.image}
                                alt={product.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                                width={getImageDims(product.image).width}
                                height={getImageDims(product.image).height}
                                loading="eager"
                                fetchPriority="high"
                            />
                        </div>

                        {/* Right: Product Details */}
                        <div className="product-horizontal-details" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: '1.6rem' }}>
                                {/* Title */}
                                <div>
                                    <h2 className="font-bold text-white mb-4 tracking-tight" style={{ fontSize: '1.6rem', lineHeight: '1.2', fontWeight: '700' }}>{product.name}</h2>
                                </div>

                                {/* Description */}
                                <p className="text-zinc-300" style={{ fontSize: '0.9rem', lineHeight: '1.6', fontWeight: '400' }}>
                                    {product.description}
                                </p>

                                {/* Spacer to push price and button to bottom */}
                                <div style={{ flex: '1' }}></div>

                                {/* Price & Add to Cart - At Bottom */}
                                <div style={{ marginTop: 'auto' }}>
                                    <div className="flex flex-wrap items-center gap-3 mb-6">
                                        <div className="text-white" style={{ fontSize: '2rem', fontWeight: '800', letterSpacing: '-0.02em' }}>{formatMoney(product.price)}</div>
                                        {product.discount > 0 && (
                                            <div className="flex flex-col items-start justify-end" style={{ paddingBottom: '0.8rem' }}>
                                                <span
                                                    className="text-zinc-400 font-medium"
                                                    style={{
                                                        fontSize: '1.6rem',
                                                        textDecoration: 'line-through',
                                                        textDecorationColor: '#ef4444',
                                                        textDecorationThickness: '2.4px'
                                                    }}
                                                >
                                                    {formatMoney(product.originalPrice)}
                                                </span>
                                                <span className="bg-emerald-500/20 text-emerald-400 px-2 py-1 rounded-lg text-xs font-bold mt-1">
                                                    {product.discount}% OFF
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    {product.managed ? (
                                        <div
                                            className="rounded-xl text-center text-sm text-amber-400 border border-amber-400/30 bg-amber-400/10"
                                            style={{ padding: '0.8rem 1.2rem', width: '100%' }}
                                            role="status"
                                        >
                                            {UNAVAILABLE_MANAGED_MESSAGE}
                                        </div>
                                    ) : (
                                        <button
                                            onClick={handleAddToCart}
                                            className="font-bold rounded-xl flex items-center justify-center"
                                            style={{
                                                fontSize: '0.8rem',
                                                padding: '0.8rem 1.2rem',
                                                width: '100%',
                                                gap: '12px',
                                                backgroundColor: '#ffffff',
                                                color: '#000000',
                                                border: '1px solid rgba(255, 255, 255, 0.1)',
                                                transition: 'all 0.2s'
                                            }}
                                            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#e5e5e5'}
                                            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = '#ffffff'}
                                        >
                                            <ShoppingCart size={16} style={{ color: '#000000' }} />
                                            <span style={{ color: '#000000' }}>Add to Cart</span>
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </motion.div>

                    {/* Detailed Information Tabs */}
                    <motion.div
                        initial={{ opacity: 0, y: 50 }}
                        whileInView={{ opacity: 1, y: 0 }}
                        viewport={{ once: true, amount: 0.2 }}
                        transition={{ duration: 0.6, ease: "easeOut" }}
                        className="product-tabs-container"
                    >
                        {/* Tab Navigation */}
                        <div className="product-tabs-nav">
                            {['specifications', 'features', 'shipping'].map((tab) => (
                                <button
                                    key={tab}
                                    onClick={() => setActiveTab(tab)}
                                    className={`product-tab-btn ${activeTab === tab ? 'active' : ''} capitalize`}
                                >
                                    {tab}
                                </button>
                            ))}
                        </div>

                        {/* Tab Content */}
                        <motion.div
                            key={activeTab}
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            transition={{ duration: 0.3 }}
                            className="min-h-[400px]"
                        >
                            {activeTab === 'specifications' && (
                                <div className="tab-content-grid">
                                    {Object.entries(product.specifications)
                                        .filter(([key]) => !UNVERIFIED_SPEC_KEYS.has(key))
                                        .map(([key, value], index) => (
                                        <motion.div
                                            key={key}
                                            initial={{ opacity: 0, y: 10 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ delay: index * 0.05 }}
                                            className="spec-card"
                                        >
                                            <div className="spec-label">{key}</div>
                                            <div className="spec-value">{value}</div>
                                        </motion.div>
                                    ))}
                                </div>
                            )}

                            {activeTab === 'features' && (
                                <div className="tab-content-grid">
                                    {product.features
                                        .filter((feature) => !UNVERIFIED_FEATURE_PATTERN.test(feature))
                                        .map((feature, index) => (
                                        <motion.div
                                            key={index}
                                            initial={{ opacity: 0, x: -10 }}
                                            animate={{ opacity: 1, x: 0 }}
                                            transition={{ delay: index * 0.05 }}
                                            className="feature-item"
                                        >
                                            <div className="feature-icon-wrapper">
                                                <Check size={24} />
                                            </div>
                                            <span className="feature-text">{feature}</span>
                                        </motion.div>
                                    ))}
                                </div>
                            )}

                            {activeTab === 'shipping' && (
                                <div className="tab-content-grid">
                                    <motion.div
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: 0.2 }}
                                        className="shipping-card"
                                    >
                                        <div className="shipping-header">
                                            <div className="shipping-icon-box">
                                                <Package size={32} />
                                            </div>
                                            <h3 className="shipping-title">Shipping &amp; Returns</h3>
                                        </div>
                                        <p className="shipping-text">
                                            Shipping options, delivery estimates and return policies are not
                                            configured in this demo. No delivery or return promise is implied.
                                        </p>
                                    </motion.div>
                                </div>
                            )}
                        </motion.div>
                    </motion.div>


                </div>
            </div>
        </div>
    );
};

export default ProductPage;
