import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Car, User, ArrowRight, Calendar, Gauge, CheckCircle, Star, ChevronDown, MapPin, Info } from 'lucide-react';
import './TradePage.css';
import { formatMoney } from '../data/money';
import SafeImage from '../components/SafeImage';
import { getImageDims } from '../utils/imageDims';
import { getVehicleListing } from '../data/vehicleRepository';

const INITIAL_FORM = {
    make: '',
    model: '',
    year: '',
    mileage: '',
    value: '',
    condition: 'Good',
    fullName: '',
    phone: '',
    email: ''
};

export default function TradePage() {
    const { id } = useParams();
    const [formData, setFormData] = useState(INITIAL_FORM);
    const [submitted, setSubmitted] = useState(false);

    // The route id resolves through the canonical vehicle repository; an
    // unknown id renders a not-found state instead of a hardcoded car.
    const listing = getVehicleListing(id);

    const handleSubmit = (e) => {
        e.preventDefault();
        // No trade-in backend exists in this demo: show feedback only.
        setSubmitted(true);
    };

    const update = (field) => (e) => setFormData({ ...formData, [field]: e.target.value });

    if (!listing) {
        return (
            <div className="trade-page-container">
                <div className="trade-card left" style={{ textAlign: 'center', alignItems: 'center', gap: '1rem' }}>
                    <h1 className="car-title" style={{ marginBottom: 0 }}>Listing not found</h1>
                    <p className="form-label" style={{ marginBottom: 0 }}>
                        This vehicle does not exist or is no longer in the demo inventory.
                    </p>
                    <Link
                        to="/buy-sell"
                        className="trade-listing-link"
                        style={{ marginTop: '1rem', marginBottom: 0 }}
                    >
                        Back to Buy &amp; Sell
                        <ArrowRight size={16} />
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <>
            <div className="trade-page-container">
                <div className="trade-grid">
                    {/* Left Column - Your Vehicle Form */}
                    <div className="trade-card left">
                        {/* Vehicle Details Section */}
                        <div className="section-header">
                            <div className="icon-box blue">
                                <Car size={20} />
                            </div>
                            <h1 className="section-title">Your Vehicle Details</h1>
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label className="form-label" htmlFor="trade-make">Make</label>
                                <input
                                    id="trade-make"
                                    type="text"
                                    placeholder="e.g. Toyota"
                                    className="form-input"
                                    value={formData.make}
                                    onChange={update('make')}
                                />
                            </div>
                            <div className="form-group">
                                <label className="form-label" htmlFor="trade-model">Model</label>
                                <input
                                    id="trade-model"
                                    type="text"
                                    placeholder="e.g. Corolla Altis"
                                    className="form-input"
                                    value={formData.model}
                                    onChange={update('model')}
                                />
                            </div>
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label className="form-label" htmlFor="trade-year">Year</label>
                                <input
                                    id="trade-year"
                                    type="text"
                                    placeholder="e.g. 2019"
                                    className="form-input"
                                    value={formData.year}
                                    onChange={update('year')}
                                />
                            </div>
                            <div className="form-group">
                                <label className="form-label" htmlFor="trade-mileage">Mileage (km)</label>
                                <input
                                    id="trade-mileage"
                                    type="text"
                                    placeholder="e.g. 45,000"
                                    className="form-input"
                                    value={formData.mileage}
                                    onChange={update('mileage')}
                                />
                            </div>
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label className="form-label" htmlFor="trade-value">Estimated Value (Rs)</label>
                                <input
                                    id="trade-value"
                                    type="text"
                                    placeholder="e.g. 3,500,000"
                                    className="form-input"
                                    value={formData.value}
                                    onChange={update('value')}
                                />
                            </div>
                            <div className="form-group">
                                <label className="form-label" htmlFor="trade-condition">Condition</label>
                                <div style={{ position: 'relative' }}>
                                    <select
                                        id="trade-condition"
                                        className="form-select"
                                        value={formData.condition}
                                        onChange={update('condition')}
                                    >
                                        <option>Good</option>
                                        <option>Excellent</option>
                                        <option>Fair</option>
                                        <option>Poor</option>
                                    </select>
                                    <ChevronDown size={16} style={{ position: 'absolute', right: '16px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: '#9CA3AF' }} />
                                </div>
                            </div>
                        </div>

                        {/* Contact Information Section */}
                        <div className="section-header" style={{ marginTop: '32px' }}>
                            <div className="icon-box purple">
                                <User size={20} />
                            </div>
                            <h2 className="section-title">Contact Information</h2>
                        </div>

                        <div className="form-group">
                            <label className="form-label" htmlFor="trade-name">Full Name</label>
                            <input
                                id="trade-name"
                                type="text"
                                placeholder="Your Name"
                                className="form-input"
                                value={formData.fullName}
                                onChange={update('fullName')}
                            />
                        </div>

                        <div className="form-row">
                            <div className="form-group">
                                <label className="form-label" htmlFor="trade-phone">Phone Number</label>
                                <input
                                    id="trade-phone"
                                    type="tel"
                                    placeholder="0300-1234567"
                                    className="form-input"
                                    value={formData.phone}
                                    onChange={update('phone')}
                                />
                            </div>
                            <div className="form-group">
                                <label className="form-label" htmlFor="trade-email">Email Address</label>
                                <input
                                    id="trade-email"
                                    type="email"
                                    placeholder="you@example.com"
                                    className="form-input"
                                    value={formData.email}
                                    onChange={update('email')}
                                />
                            </div>
                        </div>

                        <div aria-live="polite">
                            {submitted && (
                                <p className="trade-demo-message">
                                    <Info size={16} aria-hidden="true" />
                                    Demo only - your trade-in request was not sent and no offer was created.
                                </p>
                            )}
                        </div>

                        <button type="button" className="submit-btn" onClick={handleSubmit}>
                            Submit Trade-In Request
                            <ArrowRight size={20} />
                        </button>
                    </div>

                    {/* Right Column - Trading For Card (real demo listing) */}
                    <div className="trade-card right">
                        <div className="glow-purple"></div>
                        <div className="glow-blue"></div>

                        <div className="trading-for-header">
                            <div className="trading-label">Trading For</div>
                            <h2 className="car-title">{listing.name}</h2>
                            <div className="price-badge">{formatMoney(listing.price)}</div>
                        </div>

                        <div className="car-image-container">
                            <div className="car-image-wrapper">
                                <SafeImage
                                    src={listing.image}
                                    alt={listing.name}
                                    className="car-image"
                                    width={getImageDims(listing.image).width}
                                    height={getImageDims(listing.image).height}
                                />
                                <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, #111029, transparent)' }}></div>
                            </div>
                        </div>

                        <div className="detail-row">
                            <div className="detail-label">
                                <Calendar size={20} color="#60A5FA" />
                                Year
                            </div>
                            <div className="detail-value">{listing.year}</div>
                        </div>

                        <div className="detail-row">
                            <div className="detail-label">
                                <Gauge size={20} color="#C084FC" />
                                Mileage
                            </div>
                            <div className="detail-value">{listing.mileage}</div>
                        </div>

                        <div className="detail-row">
                            <div className="detail-label">
                                <CheckCircle size={20} color="#4ADE80" />
                                Condition
                            </div>
                            <div className="detail-value green">{listing.condition}</div>
                        </div>

                        <div className="detail-row">
                            <div className="detail-label">
                                <MapPin size={20} color="#F472B6" />
                                Location
                            </div>
                            <div className="detail-value">{listing.location}</div>
                        </div>

                        <Link to={`/category/cars/used/${listing.id}`} className="trade-listing-link">
                            View listing
                            <ArrowRight size={16} />
                        </Link>

                        <div className="warning-box">
                            <div className="warning-content">
                                <Star size={20} color="#EAB308" style={{ flexShrink: 0, marginTop: '2px' }} />
                                <p className="warning-text">
                                    The final trade value will be determined after physical inspection of your vehicle.
                                </p>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Features Section */}
                <div className="features-grid">
                    <div className="feature-card">
                        <div className="feature-icon-wrapper blue">
                            <CheckCircle size={32} />
                        </div>
                        <h2 className="feature-title">Transparent Pricing</h2>
                        <p className="feature-desc">Listing prices come from the local demo inventory - nothing is estimated online.</p>
                    </div>

                    <div className="feature-card">
                        <div className="feature-icon-wrapper purple">
                            <Car size={32} />
                        </div>
                        <h2 className="feature-title">Inspection First</h2>
                        <p className="feature-desc">A final trade value is only confirmed after a physical inspection.</p>
                    </div>

                    <div className="feature-card">
                        <div className="feature-icon-wrapper green">
                            <ArrowRight size={32} />
                        </div>
                        <h2 className="feature-title">Demo Only</h2>
                        <p className="feature-desc">This storefront does not process trades or send requests.</p>
                    </div>
                </div>
            </div>
        </>
    );
}
