import React from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import Layout from './components/Layout';
import PageTransition from './components/PageTransition';
import HomePage from './pages/HomePage';
import CategoryPage from './pages/CategoryPage';
import ChildCategoryPage from './pages/ChildCategoryPage';
import ProductPage from './pages/ProductPage';
import CartPage from './pages/CartPage';
import CheckoutPage from './pages/CheckoutPage';
import OrderHistoryPage from './pages/OrderHistoryPage';
import OrderDetailPage from './pages/OrderDetailPage';
import AdminOrdersPage from './pages/AdminOrdersPage';
import AdminOrderDetailPage from './pages/AdminOrderDetailPage';
import AdminCatalogPage from './pages/AdminCatalogPage';
import AdminPaymentsPage from './pages/AdminPaymentsPage';
import AdminAttentionPage from './pages/AdminAttentionPage';
import AdminOverviewPage from './pages/AdminOverviewPage';
import AdminDeliveryPage from './pages/AdminDeliveryPage';
import AdminReturnsPage from './pages/AdminReturnsPage';
import NotificationsPage from './pages/NotificationsPage';
import BuySellPage from './pages/BuySellPage';
import BuySellProductPage from './pages/BuySellProductPage';
import TradePage from './pages/TradePage';
import NotFoundPage from './pages/NotFoundPage';

import SellCarPage from './pages/SellCarPage';
import TransitionDemo from './pages/TransitionDemo';
import { CartProvider } from './context/CartContext';
import { AuthProvider } from './context/AuthContext';
import CartDrawer from './components/CartDrawer';
import CartToast from './components/CartToast';
import AuthModal from './components/AuthModal';
import GuestCartMigrationPrompt from './components/GuestCartMigrationPrompt';
import { initAppCheck } from './firebase/appCheck';

function App() {
  const location = useLocation();
  // Initialize App Check if configured (no-op in emulator/dev mode)
  initAppCheck();

  return (
    <AuthProvider>
      <CartProvider>
        <Layout>
          <PageTransition>
            <Routes location={location} key={location.pathname}>
              <Route path="/" element={<HomePage />} />
              {/* Demo route is a development aid only; unknown in production. */}
              {import.meta.env.DEV && <Route path="/demo" element={<TransitionDemo />} />}
              <Route path="/cart" element={<CartPage />} />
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
