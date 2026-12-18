import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { fetchDeliveryConfig, saveDeliveryConfig } from '../hooks/useDeliveryConfig';
import { validateDraft, parsePKRInput } from '../data/deliveryConfig';
import ConfirmDialog from '../components/ConfirmDialog';
import './AdminDeliveryPage.css';

const minorToInput = (minor) => {
  if (!Number.isSafeInteger(minor)) return '';
  const major = Math.floor(minor / 100);
  const paisa = minor % 100;
  return paisa === 0 ? String(major) : `${major}.${String(paisa).padStart(2, '0')}`;
};

const configToDraft = (config) => ({
  active: config?.active === true,
  feeInput: Number.isSafeInteger(config?.feeMinor) ? minorToInput(config.feeMinor) : '',
  cities: Array.isArray(config?.coverage?.cities)
    ? config.coverage.cities.map((entry) => ({
        city: entry.city || '',
        areas: Array.isArray(entry.areas) ? [...entry.areas] : [],
      }))
    : [],
});

const AdminDeliveryPage = () => {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();

  const [config, setConfig] = useState(null);
  const [draft, setDraft] = useState({ active: false, feeInput: '', cities: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [errors, setErrors] = useState([]);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(null);
  const [confirmActivateOpen, setConfirmActivateOpen] = useState(false);

  const isAdmin = user?.admin === true || user?.token?.admin === true;

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchDeliveryConfig();
      setConfig(data);
      setDraft(configToDraft(data));
    } catch (err) {
      setLoadError(err.message || 'Failed to load delivery configuration');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user || !isAdmin) {
      setLoading(false);
      return;
    }
    load();
  }, [user, isAdmin]);

  const updateCity = (index, city) => {
    setDraft((prev) => ({
      ...prev,
      cities: prev.cities.map((entry, i) => (i === index ? { ...entry, city } : entry)),
    }));
  };

  const addCity = () => {
    setDraft((prev) => ({ ...prev, cities: [...prev.cities, { city: '', areas: [] }] }));
  };

  const removeCity = (index) => {
    setDraft((prev) => ({ ...prev, cities: prev.cities.filter((_, i) => i !== index) }));
  };

  const addArea = (cityIndex) => {
    setDraft((prev) => ({
      ...prev,
      cities: prev.cities.map((entry, i) =>
        i === cityIndex ? { ...entry, areas: [...entry.areas, ''] } : entry
      ),
    }));
  };

  const updateArea = (cityIndex, areaIndex, area) => {
    setDraft((prev) => ({
      ...prev,
      cities: prev.cities.map((entry, i) =>
        i === cityIndex
          ? { ...entry, areas: entry.areas.map((a, j) => (j === areaIndex ? area : a)) }
          : entry
      ),
    }));
  };

  const removeArea = (cityIndex, areaIndex) => {
    setDraft((prev) => ({
      ...prev,
      cities: prev.cities.map((entry, i) =>
        i === cityIndex ? { ...entry, areas: entry.areas.filter((_, j) => j !== areaIndex) } : entry
      ),
    }));
  };

  const handleSave = (active) => {
    if (saving) return;
    if (active) {
      // Validate before asking so an invalid draft never reaches the dialog.
      const validationErrors = validateDraft({ ...draft, active: true });
      setErrors(validationErrors);
      if (validationErrors.length > 0) return;
      setConfirmActivateOpen(true);
      return;
    }
    performSave(false);
  };

  const performSave = async (active) => {
    if (saving) return;
    const nextDraft = { ...draft, active };
    const validationErrors = validateDraft(nextDraft);
    setErrors(validationErrors);
    if (validationErrors.length > 0) return;

    setSaving(true);
    setSuccess(null);
    try {
      await saveDeliveryConfig(nextDraft, user.uid || user.id);
      setSuccess(active ? 'Delivery configuration activated.' : 'Draft saved (inactive).');
      setConfirmActivateOpen(false);
      await load();
    } catch (err) {
      setErrors([err.message || 'Failed to save configuration']);
    } finally {
      setSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="admin-delivery-page admin-page">
        <h1>Delivery Settings</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="admin-delivery-page admin-page">
        <h1>Delivery Settings</h1>
        <p>Please sign in.</p>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="admin-delivery-page admin-page">
        <h1>Delivery Settings</h1>
        <p>Access denied. Admin privileges required.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="admin-delivery-page admin-page">
        <h1>Delivery Settings</h1>
        <p>Loading...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="admin-delivery-page admin-page">
        <h1>Delivery Settings</h1>
        <p className="error" role="alert">{loadError}</p>
        <button type="button" onClick={load}>Retry</button>
      </div>
    );
  }

  const status = !config
    ? { label: 'Not configured', className: 'status-missing', detail: 'Checkout is unavailable.' }
    : config.active === true
      ? { label: 'Active', className: 'status-active', detail: 'Customers are charged the configured fee.' }
      : { label: 'Inactive draft', className: 'status-inactive', detail: 'Checkout is unavailable until activated.' };

  const feePreview = parsePKRInput(draft.feeInput);

  return (
    <div className="admin-delivery-page admin-page">
      <button type="button" className="link-btn" onClick={() => navigate('/admin/orders')}>
        ← Back to Orders
      </button>
      <h1>Delivery Settings</h1>

      <div className={`delivery-status ${status.className}`} role="status">
        <strong>{status.label}</strong> - {status.detail}
      </div>

      {config?.updatedAt && (
        <p className="delivery-meta">
          Last updated: {config.updatedAt?.toDate?.()?.toLocaleString?.() || 'unknown'}
          {config.updatedBy ? ` by ${config.updatedBy}` : ''}
        </p>
      )}

      {success && <p className="delivery-success" role="status">{success}</p>}
      {errors.length > 0 && (
        <ul className="delivery-errors" role="alert">
          {errors.map((error, index) => <li key={index}>{error}</li>)}
        </ul>
      )}

      <form className="delivery-form" onSubmit={(e) => e.preventDefault()}>
        <div className="form-group">
          <label htmlFor="delivery-fee">Flat delivery fee (PKR)</label>
          <input
            id="delivery-fee"
            type="text"
            inputMode="decimal"
            placeholder="e.g. 250"
            value={draft.feeInput}
            onChange={(e) => setDraft((prev) => ({ ...prev, feeInput: e.target.value }))}
            disabled={saving}
          />
          <span className="delivery-meta">
            {feePreview.ok && feePreview.minor > 0
              ? `Stored as ${feePreview.minor} paisa.`
              : 'The amount must be configured before activation - no fee is assumed and delivery is not free.'}
          </span>
        </div>

        <div className="form-group">
          <div className="delivery-cities-header">
            <h2>Supported cities</h2>
            <button type="button" onClick={addCity} disabled={saving}>Add city</button>
          </div>
          <p className="delivery-meta">
            An empty area list means the whole city is supported. No city is supported
            until it is added here.
          </p>

          {draft.cities.length === 0 && (
            <p className="text-amber-400">No cities configured - delivery checkout stays unavailable.</p>
          )}

          {draft.cities.map((entry, cityIndex) => (
            <div key={cityIndex} className="delivery-city">
              <div className="delivery-city-row">
                <label htmlFor={`city-${cityIndex}`}>City</label>
                <input
                  id={`city-${cityIndex}`}
                  value={entry.city}
                  onChange={(e) => updateCity(cityIndex, e.target.value)}
                  disabled={saving}
                  placeholder="City name"
                />
                <button type="button" onClick={() => removeCity(cityIndex)} disabled={saving}>
                  Remove city
                </button>
              </div>

              <div className="delivery-areas">
                {entry.areas.map((area, areaIndex) => (
                  <div key={areaIndex} className="delivery-area-row">
                    <label htmlFor={`area-${cityIndex}-${areaIndex}`}>Area</label>
                    <input
                      id={`area-${cityIndex}-${areaIndex}`}
                      value={area}
                      onChange={(e) => updateArea(cityIndex, areaIndex, e.target.value)}
                      disabled={saving}
                      placeholder="Area name"
                    />
                    <button type="button" onClick={() => removeArea(cityIndex, areaIndex)} disabled={saving}>
                      Remove
                    </button>
                  </div>
                ))}
                <button type="button" onClick={() => addArea(cityIndex)} disabled={saving}>
                  Add area
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="delivery-actions">
          <button type="button" onClick={() => handleSave(false)} disabled={saving}>
            {saving ? 'Saving...' : 'Save draft (inactive)'}
          </button>
          <button type="button" className="activate-btn" onClick={() => handleSave(true)} disabled={saving}>
            {saving ? 'Saving...' : 'Activate delivery'}
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={confirmActivateOpen}
        title="Activate delivery?"
        message="Customers will be charged the configured flat fee for supported locations. You can save an inactive draft instead."
        confirmLabel="Activate"
        busy={saving}
        onConfirm={() => performSave(true)}
        onCancel={() => setConfirmActivateOpen(false)}
      />
    </div>
  );
};

export default AdminDeliveryPage;
