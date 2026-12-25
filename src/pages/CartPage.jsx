import React from 'react';
import { Link } from 'react-router-dom';
import { Trash2, Plus, Minus, ShoppingBag, ArrowLeft } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { formatMoney } from '../data/money';
import { partitionCartItems, isCartItemUnavailable, UNAVAILABLE_MANAGED_MESSAGE } from '../data/cartAvailability';
import GuestCartRecovery from '../components/GuestCartRecovery';
import SafeImage from '../components/SafeImage';
import { getImageDims } from '../utils/imageDims';
import { GuestCartMigrationBanner } from '../components/GuestCartMigrationPrompt';

const CartPage = () => {
    const { cartItems, updateQuantity, removeFromCart, cartTotals, cartHydrated, isHydrating } = useCart();

    const subtotal = cartTotals.subtotal;
    const total = cartTotals.total;
    // Managed products cannot be purchased (trusted server catalog does not
    // know them). Existing entries are preserved and flagged, never deleted.
    const { unavailable } = partitionCartItems(cartItems);
    const hasUnavailable = unavailable.length > 0;

    return (
        <div className="cart-page-container">
            <div className="container mx-auto px-4 lg:px-8">

                {/* Header */}
                <div className="cart-header">
                    <Link to="/" className="inline-flex items-center gap-2 text-gray-400 hover:text-white transition-colors mb-4">
                        <ArrowLeft size={20} />
                        <span>Continue Shopping</span>
                    </Link>
                    <h1 className="cart-title">Shopping Cart</h1>
                    <p className="cart-subtitle">{cartItems.length} items in your cart</p>
                </div>

                <GuestCartMigrationBanner />

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">

                    {/* Cart Items */}
                    <div className="lg:col-span-8 space-y-6">
                        {!cartHydrated && isHydrating ? (
                            <div className="cart-loading-state">
                                <ShoppingBag size={64} className="mx-auto text-zinc-700 mb-4 animate-pulse" />
                                <h2 className="text-2xl font-semibold text-white mb-2">Loading your cart...</h2>
                                <p className="text-gray-400 mb-6">Please wait while we load your items.</p>
                            </div>
                        ) : cartItems.length === 0 ? (
                            <div className="cart-empty-state">
                                <ShoppingBag size={64} className="mx-auto text-zinc-700 mb-4" />
                                <h2 className="text-2xl font-semibold text-white mb-2">Your cart is empty</h2>
                                <p className="text-gray-400 mb-6">Add some items to get started!</p>
                                <GuestCartRecovery className="mb-6" />
                                <Link to="/" className="inline-block bg-white text-black font-bold py-3 px-8 rounded-lg hover:bg-gray-100 transition-colors">
                                    Start Shopping
                                </Link>
                            </div>
                        ) : (
                            cartItems.map((item) => (
                                <div key={item.id} className="cart-item-card">
                                    {isCartItemUnavailable(item) && (
                                        <p className="text-amber-400 text-sm w-full" role="status">
                                            {UNAVAILABLE_MANAGED_MESSAGE} Remove this item to continue to checkout.
                                        </p>
                                    )}
                                    {/* Left: Image Placeholder */}
                                    <div className="cart-item-image-wrapper">
                                        <SafeImage
                                            src={item.image}
                                            alt={item.name}
                                            fallbackIconSize={40}
                                            className="w-full h-full object-cover"
                                            width={getImageDims(item.image).width}
                                            height={getImageDims(item.image).height}
                                        />
                                    </div>

                                    {/* Right: Product Details */}
                                    <div className="cart-item-details">
                                        <div className="cart-item-header">
                                            <div>
                                                <h3 className="cart-item-name">{item.name}</h3>
                                                <p className="cart-item-desc">{item.description}</p>
                                            </div>
                                            <button
                                                onClick={() => removeFromCart(item.id)}
                                                className="cart-item-remove hover:bg-red-500/20 transition-colors group"
                                                aria-label={`Remove ${item.name} from cart`}
                                            >
                                                <Trash2 size={20} className="text-white group-hover:text-red-500" />
                                            </button>
                                        </div>

                                        <div className="cart-item-bottom">
                                            {/* Quantity Controls */}
                                            <div className="cart-quantity-controls">
                                                <button
                                                    onClick={() => updateQuantity(item.id, item.quantity - 1)}
                                                    className="cart-qty-btn"
                                                    disabled={item.quantity <= 1}
                                                    aria-label={`Decrease quantity of ${item.name}`}
                                                >
                                                    <Minus size={16} />
                                                </button>
                                                <span className="cart-qty-value">{item.quantity}{item.overflowQuantity > 0 ? ` (+${item.overflowQuantity} awaiting resolution)` : ''}</span>
                                                <button
                                                    onClick={() => updateQuantity(item.id, item.quantity + 1)}
                                                    className="cart-qty-btn"
                                                    aria-label={`Increase quantity of ${item.name}`}
                                                >
                                                    <Plus size={16} />
                                                </button>
                                            </div>

                                            <div className="cart-item-price">
                                                {item.priceStatus === 'resolved' && item.unitPrice
                                                    ? formatMoney(item.unitPrice)
                                                    : item.legacyPrice || item.price || '--'}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Order Summary */}
                    <div className="lg:col-span-4">
                        <div className="cart-summary-card">
                            <h2 className="text-xl font-bold text-white mb-6">Order Summary</h2>

                            <div className="space-y-4">
                                    <div className="cart-summary-row">
                                        <span>Subtotal</span>
                                        <span className="text-white">{formatMoney(subtotal)}</span>
                                    </div>
                                <div className="cart-summary-row total">
                                    <span>Total</span>
                                    <span className="text-white">{formatMoney(total)}</span>
                                </div>
                                    {cartTotals.totalOverflowQuantity > 0 && (
                                        <div className="cart-summary-row text-amber-400 text-sm">
                                            <span>{cartTotals.totalOverflowQuantity} unit(s) exceed the per-item limit and await resolution.</span>
                                        </div>
                                    )}
                                {cartTotals.unresolvedLineCount > 0 && (
                                    <div className="cart-summary-row text-amber-400 text-sm">
                                        <span>{cartTotals.unresolvedLineCount} item(s) need price review and are not included in the total.</span>
                                    </div>
                                )}
                            </div>

                            {hasUnavailable ? (
                                <>
                                    <button
                                        type="button"
                                        className="cart-checkout-btn"
                                        disabled
                                        aria-describedby="cart-unavailable-note"
                                    >
                                        Proceed to Checkout
                                    </button>
                                    <p id="cart-unavailable-note" className="text-amber-400 text-sm mt-2" role="status">
                                        {UNAVAILABLE_MANAGED_MESSAGE} Remove unavailable items to continue.
                                    </p>
                                </>
                            ) : (
                                <Link
                                    to="/checkout"
                                    className="cart-checkout-btn"
                                >
                                    Proceed to Checkout
                                </Link>
                            )}
                        </div>
                    </div>

                </div>
            </div>
        </div>
    );
};

export default CartPage;
