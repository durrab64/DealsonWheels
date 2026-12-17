import React, { lazy, Suspense } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import PageTransition from './components/PageTransition';
import HomePage from './pages/HomePage';
import { CartProvider } from './context/CartContext';
import { AuthProvider } from './context/AuthContext';
import CartDrawer from './components/CartDrawer';
import CartToast from './components/CartToast';
import AuthModal from './components/AuthModal';
import GuestCartMigrationPrompt from './components/GuestCartMigrationPrompt';
import { initAppCheck } from './firebase/appCheck';

// Route-level code splitting: the home route stays eager, while catalog
// detail, account, checkout and every admin route load on demand. Vite emits
// one chunk per import.
const CategoryPage = lazy(() => import('./pages/CategoryPage'));
const ChildCategoryPage = lazy(() => import('./pages/ChildCategoryPage'));
const ProductPage = lazy(() => import('./pages/ProductPage'));
const CartPage = lazy(() => import('./pages/CartPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const OrderHistoryPage = lazy(() => import('./pages/OrderHistoryPage'));
const OrderDetailPage = lazy(() => import('./pages/OrderDetailPage'));
const AdminOrdersPage = lazy(() => import('./pages/AdminOrdersPage'));
const AdminOrderDetailPage = lazy(() => import('./pages/AdminOrderDetailPage'));
const AdminCatalogPage = lazy(() => import('./pages/AdminCatalogPage'));
const AdminPaymentsPage = lazy(() => import('./pages/AdminPaymentsPage'));
const AdminAttentionPage = lazy(() => import('./pages/AdminAttentionPage'));
const AdminOverviewPage = lazy(() => import('./pages/AdminOverviewPage'));
const AdminDeliveryPage = lazy(() => import('./pages/AdminDeliveryPage'));
const AdminReturnsPage = lazy(() => import('./pages/AdminReturnsPage'));
const SearchResultsPage = lazy(() => import('./pages/SearchResultsPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const BuySellPage = lazy(() => import('./pages/BuySellPage'));
const BuySellProductPage = lazy(() => import('./pages/BuySellProductPage'));
const TradePage = lazy(() => import('./pages/TradePage'));
const SellCarPage = lazy(() => import('./pages/SellCarPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const TransitionDemo = lazy(() => import('./pages/TransitionDemo'));

const RouteFallback = () => (
  <div className="min-h-[60vh] flex items-center justify-center text-white" role="status">
    Loading...
  </div>
);

function App() {
  const location = useLocation();
  // Initialize App Check if configured (no-op in emulator/dev mode)
  initAppCheck();

  return (
    <AuthProvider>
      <CartProvider>
        <Layout>
          <PageTransition>
            <Suspense fallback={<RouteFallback />}>
              <Routes location={location} key={location.pathname}>
                <Route path="/" element={<HomePage />} />
                {/* Demo route is a development aid only; unknown in production. */}
                {import.meta.env.DEV && <Route path="/demo" element={<TransitionDemo />} />}
                <Route path="/cart" element={<CartPage />} />
                <Route path="/search" element={<SearchResultsPage />} />
                <Route path="/checkout" element={<CheckoutPage />} />
                <Route path="/orders" element={<OrderHistoryPage />} />
                <Route path="/orders/:orderId" element={<OrderDetailPage />} />
                <Route path="/admin/orders" element={<AdminOrdersPage />} />
                <Route path="/admin/orders/:orderId" element={<AdminOrderDetailPage />} />
                <Route path="/admin/catalog" element={<AdminCatalogPage />} />
                <Route path="/admin/payments" element={<AdminPaymentsPage />} />
                <Route path="/admin/attention" element={<AdminAttentionPage />} />
                <Route path="/admin/overview" element={<AdminOverviewPage />} />
                <Route path="/admin/delivery" element={<AdminDeliveryPage />} />
                <Route path="/admin/returns" element={<AdminReturnsPage />} />
                <Route path="/notifications" element={<NotificationsPage />} />
                <Route path="/buy-sell" element={<BuySellPage />} />
                <Route path="/sell-car" element={<SellCarPage />} />
                <Route path="/category/cars/used/:id" element={<BuySellProductPage />} />
                <Route path="/trade/:id" element={<TradePage />} />

                <Route path="/category/:type" element={<CategoryPage />} />
                <Route path="/category/:type/:childId" element={<ChildCategoryPage />} />
                <Route path="/category/:type/:childId/:productId" element={<ProductPage />} />

                {/* Global 404 for URLs that match no route above. */}
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </PageTransition>
          <CartDrawer />
          <CartToast />
          <AuthModal />
          <GuestCartMigrationPrompt />
        </Layout>
      </CartProvider>
    </AuthProvider>
  );
}

export default App;
