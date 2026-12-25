import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import Hero from '../components/Hero';
import CategorySection from '../components/CategorySection';
import BuySell from '../components/BuySell';
import SafeImage from '../components/SafeImage';
import { getImageDims } from '../utils/imageDims';

import { getCategory, getGeneratedProducts } from '../data/catalogRepository';
import { formatMoney } from '../data/money';

const CATEGORY_KEYS = ['exterior', 'interior', 'tech'];

const TICKER_ITEMS = [
    'Forged wheels',
    'Performance tuning',
    'Audio systems',
    'Body kits',
    'Lighting',
    'Interior upgrades',
];

/**
 * Read a category without letting malformed provider data crash the page.
 * Returns null when the category is missing, throws, or has no products.
 */
const readCategory = (type) => {
    try {
        const category = getCategory(type);
        if (!category || !Array.isArray(category.items) || category.items.length === 0) {
            return null;
        }
        return category;
    } catch {
        return null;
    }
};

const HomePage = () => {
    // Category-dependent sections are omitted when there is no usable data;
    // Hero and BuySell always render.
    const sections = CATEGORY_KEYS
        .map((type) => ({ type, category: readCategory(type) }))
        .filter(({ category }) => category !== null);

    // Real catalog data for the editorial spotlight (never invented).
    let featured = null;
    try {
        featured = getGeneratedProducts('exterior', 'wheels')[0] || null;
    } catch {
        featured = null;
    }

    return (
        <>
            <Hero />

            <div className="home-ticker" aria-hidden="true">
                <div className="home-ticker-track">
                    {[0, 1].map((copy) => (
                        <React.Fragment key={copy}>
                            {TICKER_ITEMS.map((item) => (
                                <span key={`${copy}-${item}`}>{item}</span>
                            ))}
                        </React.Fragment>
                    ))}
                </div>
            </div>

            {sections.map(({ type, category }, sectionIndex) => (
                <div id={type} key={type} className="home-category-band">
                    <CategorySection
                        title={category.title || type}
                        items={category.items}
                        id={type}
                        type={type}
                        priority={sectionIndex === 0}
                    />
                </div>
            ))}

            {featured && (
                <section className="ds-section container home-spotlight-section" aria-labelledby="home-spotlight-title">
                    <div className="home-spotlight">
                        <div className="home-spotlight-media">
                            <SafeImage
                                src={featured.image}
                                alt={featured.name}
                                fallbackIconSize={40}
                                className="home-spotlight-image"
                                width={getImageDims(featured.image).width}
                                height={getImageDims(featured.image).height}
                            />
                        </div>
                        <div className="home-spotlight-body">
                            <span className="ds-eyebrow">Featured from the catalog</span>
                            <h2 className="ds-title" id="home-spotlight-title">
                                {featured.name}
                            </h2>
                            <p className="ds-lede">{featured.description}</p>
                            <div className="home-spotlight-meta">
                                <p className="home-spotlight-price">{formatMoney(featured.price)}</p>
                                <span className="home-spotlight-price-note">Catalog price</span>
                            </div>
                            <div className="home-spotlight-actions">
                                <Link
                                    to={`/category/exterior/wheels/${featured.id}`}
                                    className="ds-btn ds-btn--primary"
                                >
                                    View product
                                    <ArrowRight size={16} aria-hidden="true" />
                                </Link>
                            </div>
                        </div>
                    </div>
                </section>
            )}

            <BuySell />
        </>
    );
};

export default HomePage;
