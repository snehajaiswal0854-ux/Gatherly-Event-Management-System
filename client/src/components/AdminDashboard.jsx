import { useCallback, useEffect, useState } from 'react';
import { apiUrl, formatRupees, readApiJson } from '../lib/api';
import { paymentMethodLabel, paymentStatusLabel, refundStatusLabel } from '../lib/payments';

const formatDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

const formatDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString('en-IN', { dateStyle: 'medium' });
};

const EMPTY_EVENT_DRAFT = {
  title: '',
  category: 'Workshops',
  date: '',
  location: '',
  venue: '',
  price: '0',
  totalCapacity: '50',
  description: '',
  host: 'Gatherly India',
  image: '/images/india-college-fest.jpg',
  published: true,
};

const eventToDraft = (event) => ({
  title: event.title || '',
  category: event.category || '',
  date: event.date || '',
  location: event.location || '',
  venue: event.venue || '',
  price: String(event.price ?? 0),
  totalCapacity: String(event.totalCapacity ?? 0),
  description: event.description || '',
  host: event.host || 'Gatherly India',
  image: event.image || '/images/india-college-fest.jpg',
  published: event.isPublished ?? event.published ?? true,
});

const refundSummary = (payment) => {
  if (!Array.isArray(payment.refunds) || payment.refunds.length === 0) return '—';
  return payment.refunds
    .map((refund) => `${refund.statusLabel || refundStatusLabel(refund.status)} ${formatRupees(refund.amount || 0)}`)
    .join('; ');
};

const cancelMessage = (registration, data) => {
  const base = `Cancelled booking ${registration.bookingRef} and restored ${registration.quantity} seat(s).`;
  const refund = data.refund;
  if (!refund) return base;
  if (refund.status === 'refund_initiated') {
    return `${base} Refund of ${formatRupees(refund.amount || 0)} initiated. Expected refund date: ${formatDate(refund.expectedRefundDate)}. Payments and refunds are simulated.`;
  }
  if (refund.status === 'not_applicable') return `${base} No payment was taken, so a refund is not applicable.`;
  if (refund.status === 'refund_not_eligible') return `${base} This booking is not eligible for a refund.`;
  return base;
};

export default function AdminDashboard({ user, onEventsRefresh, onNavigate }) {
  const [registrations, setRegistrations] = useState([]);
  const [events, setEvents] = useState([]);
  const [summary, setSummary] = useState({
    totalRegistrations: 0,
    confirmedRegistrations: 0,
    cancelledRegistrations: 0,
    cancelledWithRefundInProgress: 0,
    totalTicketsBooked: 0,
    totalAvailableSeats: 0,
  });
  const [selectedEventId, setSelectedEventId] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [cancellingId, setCancellingId] = useState('');
  const [advancingRefundId, setAdvancingRefundId] = useState('');

  const [payments, setPayments] = useState([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [paymentsError, setPaymentsError] = useState('');

  const [eventFormOpen, setEventFormOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState('');
  const [eventDraft, setEventDraft] = useState(EMPTY_EVENT_DRAFT);
  const [eventFormError, setEventFormError] = useState('');
  const [eventSaving, setEventSaving] = useState(false);
  const [deletingEventId, setDeletingEventId] = useState('');

  const buildQueryUrl = useCallback(() => {
    const params = new URLSearchParams();
    if (selectedEventId && selectedEventId !== 'all') params.set('eventId', selectedEventId);
    if (statusFilter && statusFilter !== 'all') params.set('status', statusFilter);
    if (paymentStatusFilter && paymentStatusFilter !== 'all') params.set('paymentStatus', paymentStatusFilter);
    if (searchQuery) params.set('search', searchQuery);
    const query = params.toString();
    return apiUrl(`/api/admin/registrations${query ? `?${query}` : ''}`);
  }, [selectedEventId, statusFilter, paymentStatusFilter, searchQuery]);

  const buildPaymentsUrl = useCallback(() => {
    const params = new URLSearchParams();
    if (selectedEventId && selectedEventId !== 'all') params.set('eventId', selectedEventId);
    const query = params.toString();
    return apiUrl(`/api/admin/payments${query ? `?${query}` : ''}`);
  }, [selectedEventId]);

  const loadRegistrations = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(buildQueryUrl(), {
        credentials: 'include',
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
      });
      const data = await readApiJson(response, 'Event Manager API');
      setRegistrations(Array.isArray(data.registrations) ? data.registrations : []);
      setEvents(Array.isArray(data.events) ? data.events : []);
      if (data.summary) setSummary(data.summary);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [buildQueryUrl]);

  const loadPayments = useCallback(async (signal) => {
    setPaymentsLoading(true);
    setPaymentsError('');
    try {
      const response = await fetch(buildPaymentsUrl(), {
        credentials: 'include',
        cache: 'no-store',
        signal: signal || AbortSignal.timeout(8000),
      });
      const data = await readApiJson(response, 'Event Manager API');
      setPayments(Array.isArray(data.payments) ? data.payments : []);
    } catch (err) {
      if (err.name !== 'AbortError') setPaymentsError(err.message);
    } finally {
      setPaymentsLoading(false);
    }
  }, [buildPaymentsUrl]);

  useEffect(() => {
    if (user?.role !== 'admin') return undefined;
    const controller = new AbortController();
    fetch(buildQueryUrl(), {
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => readApiJson(response, 'Event Manager API'))
      .then((data) => {
        setRegistrations(Array.isArray(data.registrations) ? data.registrations : []);
        setEvents(Array.isArray(data.events) ? data.events : []);
        if (data.summary) setSummary(data.summary);
        setError('');
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        setLoading(false);
      });
    return () => controller.abort();
  }, [user, buildQueryUrl]);

  useEffect(() => {
    if (user?.role !== 'admin') return undefined;
    const controller = new AbortController();
    fetch(buildPaymentsUrl(), {
      credentials: 'include',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((response) => readApiJson(response, 'Event Manager API'))
      .then((data) => {
        setPayments(Array.isArray(data.payments) ? data.payments : []);
        setPaymentsError('');
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setPaymentsError(err.message);
      })
      .finally(() => {
        setPaymentsLoading(false);
      });
    return () => controller.abort();
  }, [user, buildPaymentsUrl]);

  const handleRefresh = async () => {
    await Promise.all([loadRegistrations(), loadPayments()]);
  };

  const handleSearchSubmit = (submitEvent) => {
    submitEvent.preventDefault();
    setSearchQuery(searchInput.trim());
  };

  const clearSearch = () => {
    setSearchInput('');
    setSearchQuery('');
  };

  const openCreateEvent = () => {
    setEditingEventId('');
    setEventDraft({ ...EMPTY_EVENT_DRAFT });
    setEventFormError('');
    setEventFormOpen(true);
  };

  const openEditEvent = (event) => {
    setEditingEventId(event.id);
    setEventDraft(eventToDraft(event));
    setEventFormError('');
    setEventFormOpen(true);
  };

  const closeEventForm = () => {
    setEventFormOpen(false);
    setEditingEventId('');
    setEventFormError('');
  };

  const updateDraft = (key, value) => {
    setEventDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleEventSubmit = async (submitEvent) => {
    submitEvent.preventDefault();
    setEventFormError('');
    setActionMessage('');
    setEventSaving(true);
    try {
      const payload = {
        title: eventDraft.title.trim(),
        category: eventDraft.category.trim(),
        date: eventDraft.date.trim(),
        location: eventDraft.location.trim(),
        venue: eventDraft.venue.trim(),
        price: Number(eventDraft.price),
        totalCapacity: Number(eventDraft.totalCapacity),
        description: eventDraft.description.trim(),
        host: eventDraft.host.trim(),
        image: eventDraft.image.trim(),
        published: Boolean(eventDraft.published),
      };
      const response = await fetch(
        apiUrl(editingEventId
          ? `/api/admin/events/${encodeURIComponent(editingEventId)}`
          : '/api/admin/events'),
        {
          method: editingEventId ? 'PUT' : 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15000),
        }
      );
      const data = await readApiJson(response, 'Event Manager API');
      setActionMessage(data.message || (editingEventId ? 'Event updated.' : 'Event created.'));
      closeEventForm();
      await Promise.all([loadRegistrations(), loadPayments()]);
      onEventsRefresh?.();
    } catch (err) {
      setEventFormError(err.message);
    } finally {
      setEventSaving(false);
    }
  };

  const handleDeleteEvent = async (event) => {
    if (!window.confirm(`Delete "${event.title}"? It will be hidden from public listings. Existing bookings and references will be preserved.`)) return;
    setDeletingEventId(event.id);
    setError('');
    setActionMessage('');
    try {
      const response = await fetch(apiUrl(`/api/admin/events/${encodeURIComponent(event.id)}`), {
        method: 'DELETE',
        credentials: 'include',
        signal: AbortSignal.timeout(15000),
      });
      const data = await readApiJson(response, 'Event Manager API');
      setActionMessage(data.message || 'Event deleted.');
      await Promise.all([loadRegistrations(), loadPayments()]);
      onEventsRefresh?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingEventId('');
    }
  };

  const handleCancelRegistration = async (registration) => {
    if (!window.confirm(`Cancel booking ${registration.bookingRef}? Seats will be restored and a refund flow will start if eligible. Payments and refunds are simulated — no real money is transferred.`)) return;
    setCancellingId(registration.id);
    setError('');
    setActionMessage('');
    try {
      const response = await fetch(apiUrl(`/api/admin/registrations/${encodeURIComponent(registration.id)}/cancel`), {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(15000),
      });
      const data = await readApiJson(response, 'Event Manager API');
      setActionMessage(cancelMessage(registration, data));
      await Promise.all([loadRegistrations(), loadPayments()]);
      onEventsRefresh?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setCancellingId('');
    }
  };

  const handleAdvanceRefund = async (registration) => {
    setAdvancingRefundId(registration.id);
    setError('');
    setActionMessage('');
    try {
      const response = await fetch(apiUrl(`/api/admin/registrations/${encodeURIComponent(registration.id)}/refund/advance`), {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(15000),
      });
      const data = await readApiJson(response, 'Event Manager API');
      setActionMessage(data.message || 'Refund status updated.');
      await Promise.all([loadRegistrations(), loadPayments()]);
    } catch (err) {
      setError(err.message);
      await Promise.all([loadRegistrations(), loadPayments()]);
    } finally {
      setAdvancingRefundId('');
    }
  };

  if (!user || user.role !== 'admin') {
    return (
      <main className="dashboard section">
        <div className="container">
          <div className="dashboard__panel">
            <p className="eyebrow">Protected Area</p>
            <h1 className="section-title">Event Manager Access Required</h1>
            <p className="hero__description" style={{ marginTop: '12px' }}>
              You are signed in as {user?.email}, which does not have manager permissions.
            </p>
            <button type="button" className="btn btn--primary" onClick={() => onNavigate?.('/')}>
              Return to Events
            </button>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="dashboard section">
      <div className="container">
        <div className="section-header">
          <div>
            <p className="eyebrow">Event Manager Dashboard</p>
            <h1 className="section-title">Events, Bookings, Payments & Refunds</h1>
            <p className="dashboard__notice" style={{ marginTop: '10px' }}>
              All payments and refunds shown here are simulated. No real money is collected, transferred, or refunded.
            </p>
          </div>
          <button type="button" className="btn btn--outline" onClick={handleRefresh} disabled={loading || paymentsLoading}>
            {loading || paymentsLoading ? 'Refreshing…' : 'Refresh Data'}
          </button>
        </div>

        <section className="admin-summary" aria-label="Registration summary">
          <article className="admin-stat">
            <span>Total Registrations</span>
            <strong>{summary.totalRegistrations}</strong>
          </article>
          <article className="admin-stat">
            <span>Confirmed</span>
            <strong>{summary.confirmedRegistrations}</strong>
          </article>
          <article className="admin-stat">
            <span>Cancelled / Refund Active</span>
            <strong>{summary.cancelledRegistrations} / {summary.cancelledWithRefundInProgress ?? 0}</strong>
          </article>
          <article className="admin-stat">
            <span>Tickets Booked</span>
            <strong>{summary.totalTicketsBooked}</strong>
          </article>
        </section>

        {actionMessage && (
          <div className="auth-confirmation" role="status" style={{ marginTop: '20px' }}>
            <p className="auth-confirmation__copy">{actionMessage}</p>
          </div>
        )}
        {error && <p className="auth-error" role="alert" style={{ marginTop: '20px' }}>{error}</p>}

        <section className="dashboard__panel" aria-labelledby="admin-events-heading">
          <div className="admin-filters">
            <h2 id="admin-events-heading" className="dashboard__title" style={{ marginBottom: 0 }}>Event Management</h2>
            <button type="button" className="btn btn--primary" onClick={openCreateEvent}>
              Create Event
            </button>
          </div>

          {eventFormOpen && (
            <form className="auth-form" onSubmit={handleEventSubmit} noValidate style={{ marginTop: '20px' }}>
              <h3 className="registration-form__heading">{editingEventId ? 'Edit Event' : 'Create New Event'}</h3>
              {eventFormError && <p className="auth-error" role="alert">{eventFormError}</p>}
              <div className="registration-form__grid">
                <div className="auth-form__group">
                  <label htmlFor="event-title" className="auth-form__label">Event Name *</label>
                  <input id="event-title" type="text" required minLength={2} maxLength={140} className="auth-form__input" value={eventDraft.title} onChange={(e) => updateDraft('title', e.target.value)} placeholder="Event name" />
                </div>
                <div className="auth-form__group">
                  <label htmlFor="event-category" className="auth-form__label">Category *</label>
                  <input id="event-category" type="text" required minLength={2} maxLength={60} className="auth-form__input" value={eventDraft.category} onChange={(e) => updateDraft('category', e.target.value)} placeholder="Music & Concerts" />
                </div>
                <div className="auth-form__group">
                  <label htmlFor="event-date" className="auth-form__label">Date & Time *</label>
                  <input id="event-date" type="text" required maxLength={120} className="auth-form__input" value={eventDraft.date} onChange={(e) => updateDraft('date', e.target.value)} placeholder="18 Jan 2027 · 6:30 PM" />
                </div>
                <div className="auth-form__group">
                  <label htmlFor="event-location" className="auth-form__label">City *</label>
                  <input id="event-location" type="text" required maxLength={100} className="auth-form__input" value={eventDraft.location} onChange={(e) => updateDraft('location', e.target.value)} placeholder="Kolkata" />
                </div>
                <div className="auth-form__group">
                  <label htmlFor="event-venue" className="auth-form__label">Venue *</label>
                  <input id="event-venue" type="text" required maxLength={140} className="auth-form__input" value={eventDraft.venue} onChange={(e) => updateDraft('venue', e.target.value)} placeholder="Venue name" />
                </div>
                <div className="auth-form__group">
                  <label htmlFor="event-price" className="auth-form__label">Ticket Price (INR) *</label>
                  <input id="event-price" type="number" required min="0" step="0.01" className="auth-form__input" value={eventDraft.price} onChange={(e) => updateDraft('price', e.target.value)} />
                </div>
                <div className="auth-form__group">
                  <label htmlFor="event-capacity" className="auth-form__label">Total Capacity (Seats) *</label>
                  <input id="event-capacity" type="number" required min="1" step="1" className="auth-form__input" value={eventDraft.totalCapacity} onChange={(e) => updateDraft('totalCapacity', e.target.value)} />
                </div>
                <div className="auth-form__group">
                  <label htmlFor="event-host" className="auth-form__label">Host</label>
                  <input id="event-host" type="text" maxLength={100} className="auth-form__input" value={eventDraft.host} onChange={(e) => updateDraft('host', e.target.value)} placeholder="Gatherly India" />
                </div>
                <div className="auth-form__group">
                  <label htmlFor="event-image" className="auth-form__label">Image Path</label>
                  <input id="event-image" type="text" maxLength={500} className="auth-form__input" value={eventDraft.image} onChange={(e) => updateDraft('image', e.target.value)} placeholder="/images/india-college-fest.jpg" />
                </div>
              </div>
              <div className="auth-form__group">
                <label htmlFor="event-description" className="auth-form__label">Description</label>
                <textarea id="event-description" rows={4} maxLength={5000} className="auth-form__input" value={eventDraft.description} onChange={(e) => updateDraft('description', e.target.value)} placeholder="Tell attendees about the event." />
              </div>
              <label className="discovery-toolbar__checkbox">
                <input type="checkbox" checked={Boolean(eventDraft.published)} onChange={(e) => updateDraft('published', e.target.checked)} />
                <span>Published (visible on the public events page)</span>
              </label>
              <div className="registration-confirmation__actions">
                <button type="button" className="btn btn--outline" onClick={closeEventForm} disabled={eventSaving}>
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={eventSaving}>
                  {eventSaving ? 'Saving…' : (editingEventId ? 'Save Changes' : 'Create Event')}
                </button>
              </div>
            </form>
          )}

          <div className="admin-table-wrap" style={{ marginTop: '20px' }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Category</th>
                  <th>Date & Time</th>
                  <th>City</th>
                  <th>Venue</th>
                  <th>Price</th>
                  <th>Capacity</th>
                  <th>Booked</th>
                  <th>Available Seats</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td>{ev.title}</td>
                    <td>{ev.category}</td>
                    <td>{ev.date}</td>
                    <td>{ev.location}</td>
                    <td>{ev.venue}</td>
                    <td>{formatRupees(Number(ev.price) || 0)}</td>
                    <td>{ev.totalCapacity}</td>
                    <td>{ev.bookedSeats}</td>
                    <td><strong>{ev.availableSeats}</strong></td>
                    <td>{ev.isArchived ? 'Deleted (archived)' : (ev.isPublished ? 'Published' : 'Hidden')}</td>
                    <td>
                      {ev.isArchived ? (
                        '—'
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                          <button type="button" className="btn btn--outline" onClick={() => openEditEvent(ev)}>
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn--ghost"
                            disabled={deletingEventId === ev.id}
                            onClick={() => void handleDeleteEvent(ev)}
                          >
                            {deletingEventId === ev.id ? 'Deleting…' : 'Delete'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="dashboard__panel" aria-labelledby="admin-registrations-heading">
          <div className="admin-filters">
            <h2 id="admin-registrations-heading" className="dashboard__title" style={{ marginBottom: 0 }}>
              All Bookings
            </h2>
            <form className="admin-filters__controls" onSubmit={handleSearchSubmit}>
              <label className="discovery-toolbar__select-wrap">
                <span className="sr-only">Search bookings</span>
                <input
                  type="search"
                  aria-label="Search bookings by name, email, mobile, booking reference or registration ID"
                  className="auth-form__input"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search name, email, ref, registration ID"
                  maxLength={100}
                />
              </label>
              <button type="submit" className="btn btn--outline">Search</button>
              {searchQuery && (
                <button type="button" className="btn btn--ghost" onClick={clearSearch}>Clear</button>
              )}
            </form>
            <div className="admin-filters__controls">
              <label className="discovery-toolbar__select-wrap">
                <span className="sr-only">Filter bookings by event</span>
                <select
                  aria-label="Filter bookings by event"
                  className="discovery-toolbar__select"
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                >
                  <option value="all">All events</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.title}{ev.isArchived ? ' (deleted)' : ''}</option>
                  ))}
                </select>
              </label>

              <label className="discovery-toolbar__select-wrap">
                <span className="sr-only">Filter bookings by status</span>
                <select
                  aria-label="Filter bookings by status"
                  className="discovery-toolbar__select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="all">All booking statuses</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>

              <label className="discovery-toolbar__select-wrap">
                <span className="sr-only">Filter bookings by payment status</span>
                <select
                  aria-label="Filter bookings by payment status"
                  className="discovery-toolbar__select"
                  value={paymentStatusFilter}
                  onChange={(e) => setPaymentStatusFilter(e.target.value)}
                >
                  <option value="all">All payment statuses</option>
                  <option value="success">Successful</option>
                  <option value="not_required">No Payment Required</option>
                  <option value="legacy_unpaid">Before payments · Not paid</option>
                  <option value="refund_initiated">Refund Initiated</option>
                  <option value="refund_processing">Refund Processing</option>
                  <option value="refund_completed">Refund Completed</option>
                  <option value="refund_not_eligible">Refund Not Eligible</option>
                  <option value="demo_paid">Paid (Legacy)</option>
                  <option value="failed">Payment Failed</option>
                  <option value="demo_failed">Payment Failed (Legacy)</option>
                </select>
              </label>
            </div>
          </div>

          {loading ? (
            <p className="dashboard__empty" style={{ marginTop: '20px' }}>Loading bookings…</p>
          ) : registrations.length === 0 ? (
            <p className="dashboard__empty" style={{ marginTop: '20px' }}>No bookings match the selected filters.</p>
          ) : (
            <div className="admin-table-wrap" style={{ marginTop: '20px' }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Booking Reference</th>
                    <th>Registration ID</th>
                    <th>Transaction ID</th>
                    <th>Event</th>
                    <th>Registrant</th>
                    <th>Email</th>
                    <th>Mobile</th>
                    <th>Tickets</th>
                    <th>Amount</th>
                    <th>Payment Status</th>
                    <th>Refund Status</th>
                    <th>Booking Status</th>
                    <th>Booked On</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {registrations.map((reg) => {
                    const refundStatus = reg.refundStatus || 'not_applicable';
                    const canAdvanceRefund = reg.status === 'cancelled' && ['refund_initiated', 'refund_processing'].includes(refundStatus);
                    const refundActionLabel = refundStatus === 'refund_initiated' ? 'Mark Processing' : 'Mark Completed';
                    return (
                      <tr key={reg.id}>
                        <td><code>{reg.bookingRef}</code></td>
                        <td><code>{reg.registrationId}</code></td>
                        <td><code>{reg.transactionId || '—'}</code></td>
                        <td>{reg.event?.title || 'Unknown event'}</td>
                        <td>{reg.fullName}</td>
                        <td>{reg.email}</td>
                        <td>{reg.mobileNumber}</td>
                        <td>{reg.quantity}</td>
                        <td>{formatRupees(reg.totalAmount ?? 0)}</td>
                        <td>{paymentStatusLabel(reg.paymentStatus)}</td>
                        <td>
                          <div>
                            {refundStatusLabel(refundStatus)}
                            {reg.refundStatus !== 'not_applicable' && refundStatus !== 'not_applicable' && reg.refundAmount > 0 && (
                              <> · {formatRupees(reg.refundAmount)}</>
                            )}
                          </div>
                          {reg.refundTransactionId && (
                            <div style={{ marginTop: '4px', fontSize: '0.82rem' }}>
                              Refund ID: <code>{reg.refundTransactionId}</code>
                            </div>
                          )}
                          {(reg.refundInitiatedAt || reg.refundProcessingAt || reg.refundCompletedDate) && (
                            <div style={{ marginTop: '2px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                              {reg.refundInitiatedAt ? `Initiated: ${formatDateTime(reg.refundInitiatedAt)}` : ''}
                              {reg.refundProcessingAt ? `${reg.refundInitiatedAt ? ' · ' : ''}Processing: ${formatDateTime(reg.refundProcessingAt)}` : ''}
                              {reg.refundCompletedDate ? `${(reg.refundInitiatedAt || reg.refundProcessingAt) ? ' · ' : ''}Completed: ${formatDateTime(reg.refundCompletedDate)}` : ''}
                            </div>
                          )}
                          {reg.refundReason && ['not_applicable', 'refund_not_eligible'].includes(refundStatus) && (
                            <div style={{ marginTop: '2px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>{reg.refundReason}</div>
                          )}
                        </td>
                        <td>
                          <span className={`status-pill ${reg.status === 'confirmed' ? 'status-pill--confirmed' : 'status-pill--cancelled'}`}>
                            {reg.status === 'confirmed' ? 'Confirmed' : 'Cancelled'}
                          </span>
                        </td>
                        <td>{formatDateTime(reg.createdAt)}</td>
                        <td>
                          {reg.status === 'confirmed' ? (
                            <button
                              type="button"
                              className="btn btn--outline"
                              disabled={cancellingId === reg.id}
                              onClick={() => void handleCancelRegistration(reg)}
                            >
                              {cancellingId === reg.id ? 'Cancelling…' : 'Cancel'}
                            </button>
                          ) : canAdvanceRefund ? (
                            <button
                              type="button"
                              className="btn btn--outline"
                              disabled={advancingRefundId === reg.id}
                              onClick={() => void handleAdvanceRefund(reg)}
                            >
                              {advancingRefundId === reg.id ? 'Updating…' : refundActionLabel}
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="dashboard__panel" aria-labelledby="admin-payments-heading">
          <div className="admin-filters">
            <h2 id="admin-payments-heading" className="dashboard__title" style={{ marginBottom: 0 }}>
              Payment History
            </h2>
          </div>
          {paymentsError && <p className="auth-error" role="alert" style={{ marginTop: '20px' }}>{paymentsError}</p>}
          {paymentsLoading ? (
            <p className="dashboard__empty" style={{ marginTop: '20px' }}>Loading payments…</p>
          ) : payments.length === 0 ? (
            <p className="dashboard__empty" style={{ marginTop: '20px' }}>No payments found yet.</p>
          ) : (
            <div className="admin-table-wrap" style={{ marginTop: '20px' }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Transaction ID</th>
                    <th>Order ID</th>
                    <th>Booking Ref</th>
                    <th>Registration ID</th>
                    <th>Event</th>
                    <th>Email</th>
                    <th>Amount</th>
                    <th>Method</th>
                    <th>Payment Status</th>
                    <th>Refund Status</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((payment) => (
                    <tr key={payment.id}>
                      <td><code>{payment.transactionId || '—'}</code></td>
                      <td><code>{payment.orderId || '—'}</code></td>
                      <td>{payment.bookingRef ? <code>{payment.bookingRef}</code> : '—'}</td>
                      <td>{payment.registrationId ? <code>{payment.registrationId}</code> : '—'}</td>
                      <td>{payment.eventTitle || 'Unknown event'}</td>
                      <td>{payment.email || '—'}</td>
                      <td>{formatRupees(payment.amount ?? 0)}</td>
                      <td>{payment.methodLabel || paymentMethodLabel(payment.method)}</td>
                      <td>{payment.statusLabel || paymentStatusLabel(payment.status)}</td>
                      <td>{refundSummary(payment)}</td>
                      <td>{formatDateTime(payment.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
