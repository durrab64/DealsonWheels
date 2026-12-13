import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useCustomerOrders } from '../hooks/useCustomerOrders';
import { deriveNotifications } from '../data/orderNotifications';
import {
  loadReadIds,
  markRead,
  markAllRead,
} from '../data/notificationReadState';
import './NotificationsPage.css';

const formatWhen = (millis) =>
  millis == null ? 'Date unavailable' : new Date(millis).toLocaleString();

const NotificationsPage = () => {
  const { user, openLogin } = useAuth();
  const { orders, loading, error } = useCustomerOrders();

  // Device-local read state, tagged with the identity it belongs to. When the
  // signed-in account changes the state is adjusted during render (the React
  // "derive state from props" pattern) instead of in an effect.
  const userId = user?.id || null;
  const [readState, setReadState] = useState(() => ({
    userId,
    ids: loadReadIds(),
  }));
  if (readState.userId !== userId) {
    setReadState({ userId, ids: loadReadIds() });
  }
  const readIds = readState.ids;
  const updateReadIds = (ids) => setReadState({ userId, ids });

  const notifications = useMemo(() => deriveNotifications(orders), [orders]);
  const unreadCount = notifications.filter((n) => !readIds.has(n.id)).length;

  if (!user) {
    return (
      <div className="notifications-page">
        <h1>Notifications</h1>
        <p>Please sign in to see your order notifications.</p>
        <button onClick={openLogin}>Sign In</button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="notifications-page">
        <h1>Notifications</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="notifications-page">
        <h1>Notifications</h1>
        <p className="error" role="alert">{error.message || 'Failed to load notifications'}</p>
      </div>
    );
  }

  const handleMarkAll = () => {
    updateReadIds(markAllRead(notifications.map((n) => n.id)));
  };

  return (
    <div className="notifications-page">
      <h1>Notifications</h1>
      <p className="notifications-note">
        Unread state is stored on this device only and does not sync across
        devices. Notifications are derived from your order records.
      </p>

      {notifications.length === 0 ? (
        <p>No notifications yet. Order updates will appear here.</p>
      ) : (
        <>
          <div className="notifications-toolbar">
            <span>{unreadCount} unread</span>
            <button type="button" onClick={handleMarkAll} disabled={unreadCount === 0}>
              Mark all as read
            </button>
          </div>
          <ul className="notification-list">
            {notifications.map((n) => {
              const isRead = readIds.has(n.id);
              return (
                <li
                  key={n.id}
                  className={`notification-item ${isRead ? 'read' : 'unread'}`}
                >
                  <div className="notification-body">
                    <strong>{n.title}</strong>
                    {!isRead && <span className="unread-dot" aria-label="Unread" />}
                    <p>{n.message}</p>
                    <span className="notification-time">{formatWhen(n.atMillis)}</span>
                  </div>
                  <Link
                    to={`/orders/${n.orderId}`}
                    className="notification-link"
                    aria-label={`View order ${n.orderRef}`}
                    onClick={() => updateReadIds(markRead(n.id))}
                  >
                    View order
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
};

export default NotificationsPage;
