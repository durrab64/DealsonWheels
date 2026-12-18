import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ORDER_STATUSES, statusLabel } from '../data/orderStatus';
import { loadOrderOverview } from '../data/adminOverview';
import './AdminOverviewPage.css';

const AdminOverviewPage = () => {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const isAdmin = user?.admin === true || user?.token?.admin === true;

  useEffect(() => {
    if (!user || !isAdmin) return undefined;
    let cancelled = false;
    // No synchronous setState here: the initial state is loading, and the
    // retry/refresh handlers set it before bumping the token.
    loadOrderOverview()
      .then((result) => {
        if (!cancelled) setOverview(result);
      })
      .catch((err) => {
        if (!cancelled) {
          // Never show zero for a failed aggregation.
          setOverview(null);
          setError(err.message || 'Failed to load overview');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [user, isAdmin, reloadToken]);

  const retry = () => {
    setLoading(true);
    setError(null);
    setReloadToken((n) => n + 1);
  };

  if (isLoading) {
    return (
      <div className="admin-overview-page admin-page">
        <h1>Order Overview</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-overview-page admin-page">
        <h1>Order Overview</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-overview-page admin-page">
        <h1>Order Overview</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-overview-page admin-page">
        <h1>Order Overview</h1>
        <p>Loading counts...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-overview-page admin-page">
        <h1>Order Overview</h1>
        <p className="error" role="alert">{error}</p>
        <button type="button" onClick={retry}>Retry</button>
      </div>
    );
  }

  return (
    <div className="admin-overview-page admin-page">
      <button type="button" className="link-btn" onClick={() => navigate('/admin/orders')}>
        ← Back to Orders
      </button>
      <h1>Order Overview</h1>
      <p className="overview-note">
        Read-only counts computed from the orders currently available to the query.
      </p>

      <section className="overview-cards">
        <div className="overview-card">
          <span className="overview-label">Total orders</span>
          <strong className="overview-value">{overview.total}</strong>
        </div>
        <div className="overview-card">
          <span className="overview-label">Pending confirmations</span>
          <strong className="overview-value">{overview.pending}</strong>
        </div>
        <div className="overview-card">
          <span className="overview-label">Delivered COD, payment not recorded as collected</span>
          <strong className="overview-value">{overview.deliveredCodUnpaid + overview.deliveredCodUnclassified}</strong>
          <span className="overview-sub">of {overview.deliveredCod} delivered COD orders</span>
        </div>
        <div className="overview-card">
          <span className="overview-label">Delivered orders not attributed to COD</span>
          <strong className="overview-value">{overview.deliveredNonCodOrUnattributed}</strong>
          <span className="overview-sub">of {overview.deliveredTotal} delivered (all methods)</span>
        </div>
      </section>

      <section className="overview-section">
        <h2>Lifecycle status</h2>
        <ul className="overview-status-list">
          {ORDER_STATUSES.map((status) => (
            <li key={status}>
              <span>{statusLabel(status)}</span>
              <span className="overview-status-count">{overview.statusCounts[status] ?? 0}</span>
            </li>
          ))}
        </ul>
        {overview.unclassified > 0 && (
          <p className="text-amber-400 overview-note">
            {overview.unclassified} order(s) have a status outside the approved lifecycle.
          </p>
        )}
      </section>

      <section className="overview-section">
        <h2>Delivered COD detail</h2>
        <p className="overview-note">
          Includes only orders explicitly marked as COD ({overview.deliveredCod}{' '}
          delivered COD orders).
        </p>
        <ul className="overview-status-list">
          <li><span>Recorded as collected</span><span className="overview-status-count">{overview.deliveredCodCollected}</span></li>
          <li><span>Explicitly unpaid</span><span className="overview-status-count">{overview.deliveredCodUnpaid}</span></li>
          <li><span>Other or missing payment status</span><span className="overview-status-count">{overview.deliveredCodUnclassified}</span></li>
        </ul>
        <p className="overview-note">
          A missing or unrecognized payment status is neither assumed unpaid nor
          assumed collected. Those orders need manual review in the order queue.
        </p>
      </section>

      <section className="overview-section">
        <h2>Delivered orders not attributed to COD</h2>
        <p className="overview-status-count">{overview.deliveredNonCodOrUnattributed}</p>
        <p className="overview-note">
          Includes delivered orders with an explicit non-COD payment method and
          delivered orders with a missing or unrecognized payment method. None of
          these are counted as COD.
        </p>
      </section>

      <section className="overview-warning" role="note">
        <h2>Completeness warning</h2>
        <ul>
          <li>Historical lifecycle metadata may be incomplete.</li>
          <li>Some historical payment collection records may lack recorded amounts.</li>
          <li>These counts describe records currently available to the query.</li>
          <li>This page is not a lifetime financial or accounting report.</li>
          <li>This page does not indicate that production order mutations are operational.</li>
        </ul>
      </section>

      <button type="button" onClick={retry}>
        Refresh counts
      </button>
    </div>
  );
};

export default AdminOverviewPage;
