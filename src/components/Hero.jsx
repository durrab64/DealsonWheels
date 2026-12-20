import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { products } from '../data/catalog/products';
import { getCategoryEntries } from '../data/catalogRepository';

// Decorative automotive photography. If it fails to load the scrim keeps the
// hero readable (see .nf-hero-media fallback colour in foundation.css).
const HERO_IMAGE =
    'https://images.unsplash.com/photo-1617788138017-80ad40651399?q=80&w=2070&auto=format&fit=crop';

const Hero = () => {
    const departmentCount = getCategoryEntries().length;

    return (
        <section className="nf-hero" aria-labelledby="hero-title">
            <div
                className="nf-hero-media"
                style={{ backgroundImage: `url("${HERO_IMAGE}")` }}
                aria-hidden="true"
            />
            <div className="nf-hero-scrim" aria-hidden="true" />

            <div className="nf-hero-inner container">
                <p className="nf-hero-kicker">Automotive upgrades · Pakistan</p>

                <h1 className="nf-hero-title" id="hero-title">
                    DEALS ON{' '}
                    <span className="nf-hero-title-accent">WHEELS</span>
                </h1>

                <p className="nf-hero-sub">
                    Elevate your driving experience with premium modifications.
                    From body kits to tech upgrades, we transform your ride.
                </p>

                <div className="nf-hero-actions">
                    <Link to="/category/exterior" className="ds-btn ds-btn--primary">
                        Explore Upgrades
                        <ArrowRight size={18} aria-hidden="true" />
                    </Link>
                    <Link to="/sell-car" className="ds-btn ds-btn--ghost">
                        Sell Your Car
                    </Link>
                </div>

                <dl className="nf-hero-stats">
                    <div>
                        <dt>{products.length}</dt>
                        <dd>Curated parts</dd>
                    </div>
                    <div>
                        <dt>{departmentCount}</dt>
                        <dd>Departments</dd>
                    </div>
                    <div>
                        <dt>COD</dt>
                        <dd>Cash on delivery</dd>
                    </div>
                </dl>
            </div>
        </section>
    );
};

export default Hero;
