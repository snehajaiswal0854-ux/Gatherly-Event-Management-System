import { useCallback, useEffect, useState } from 'react';
import { apiUrl, readApiJson } from '../lib/api';

const formatDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
};

export default function AdminDashboard({ user, onEventsRefresh, onNavigate }) {
  const [registrations, setRegistrations] = useState([]);
  const [events, setEvents] = useState([]);
  const [summary, setSummary] = useState({
    totalRegistrations: 0,
    confirmedRegistrations: 0,
    cancelledRegistrations: 0,
    totalTicketsBooked: 0,
    totalAvailableSeats: 0,
  });
  const [selectedEventId, setSelectedEventId] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [cancellingId, setCancellingId] = useState('');

  const buildQueryUrl = useCallback(() => {
    const params = new URLSearchParams();
    if (selectedEventId && selectedEventId !== 'all') params.set('eventId', selectedEventId);
    if (statusFilter && statusFilter !== 'all') params.set('status', statusFilter);
    const query = params.toString();
    return apiUrl(`/api/admin/registrations${query ? `?${query}` : ''}`);
  }, [selectedEventId, statusFilter]);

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

  const handleCancelRegistration = async (registration) => {
    setCancellingId(registration.id);
    setError('');
    setActionMessage('');
    try {
      const response = await fetch(apiUrl(`/api/admin/registrations/${encodeURIComponent(registration.id)}/cancel`), {
        method: 'POST',
        credentials: 'include',
        signal: AbortSignal.timeout(8000),
      });
      await readApiJson(response, 'Event Manager API');
      setActionMessage(`Cancelled registration ${registration.bookingRef} and restored ${registration.quantity} seat(s).`);
      await loadRegistrations();
      onEventsRefresh?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setCancellingId('');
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
            <h1 className="section-title">Registrations & Seat Capacity</h1>
          </div>
          <button type="button" className="btn btn--outline" onClick={loadRegistrations} disabled={loading}>
            {loading ? 'Refreshing…' : 'Refresh Data'}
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
            <span>Tickets Booked</span>
            <strong>{summary.totalTicketsBooked}</strong>
          </article>
          <article className="admin-stat">
            <span>Available Seats (All Events)</span>
            <strong>{summary.totalAvailableSeats}</strong>
          </article>
        </section>

        {actionMessage && (
          <div className="auth-confirmation" role="status" style={{ marginTop: '20px' }}>
            <p className="auth-confirmation__copy">{actionMessage}</p>
          </div>
        )}
        {error && <p className="auth-error" role="alert" style={{ marginTop: '20px' }}>{error}</p>}

        <section className="dashboard__panel" aria-labelledby="admin-events-capacity">
          <h2 id="admin-events-capacity" className="dashboard__title">Event Capacity Overview</h2>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>City</th>
                  <th>Date</th>
                  <th>Capacity</th>
                  <th>Booked</th>
                  <th>Available Seats</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td>{ev.title}</td>
                    <td>{ev.location}</td>
                    <td>{ev.date}</td>
                    <td>{ev.totalCapacity}</td>
                    <td>{ev.bookedSeats}</td>
                    <td><strong>{ev.availableSeats}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="dashboard__panel" aria-labelledby="admin-registrations-heading">
          <div className="admin-filters">
            <h2 id="admin-registrations-heading" className="dashboard__title" style={{ marginBottom: 0 }}>
              All Registrations
            </h2>
            <div className="admin-filters__controls">
              <label className="discovery-toolbar__select-wrap">
                <span className="sr-only">Filter by event</span>
                <select
                  aria-label="Filter registrations by event"
                  className="discovery-toolbar__select"
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                >
                  <option value="all">All events</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.title}</option>
                  ))}
                </select>
              </label>

              <label className="discovery-toolbar__select-wrap">
                <span className="sr-only">Filter by status</span>
                <select
                  aria-label="Filter registrations by status"
                  className="discovery-toolbar__select"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="all">All statuses</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>
            </div>
          </div>

          {loading ? (
            <p className="dashboard__empty" style={{ marginTop: '20px' }}>Loading registrations…</p>
          ) : registrations.length === 0 ? (
            <p className="dashboard__empty" style={{ marginTop: '20px' }}>No registrations match the selected filters.</p>
          ) : (
            <div className="admin-table-wrap" style={{ marginTop: '20px' }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Reference ID</th>
                    <th>Event</th>
                    <th>Registrant Name</th>
                    <th>Email</th>
                    <th>Mobile Number</th>
                    <th>Tickets</th>
                    <th>Registration Date</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {registrations.map((reg) => (
                    <tr key={reg.id}>
                      <td><code>{reg.bookingRef}</code></td>
                      <td>{reg.event?.title || 'Unknown event'}</td>
                      <td>{reg.fullName}</td>
                      <td>{reg.email}</td>
                      <td>{reg.mobileNumber}</td>
                      <td>{reg.quantity}</td>
                      <td>{formatDateTime(reg.createdAt)}</td>
                      <td>
                        <span className={`status-pill ${reg.status === 'confirmed' ? 'status-pill--confirmed' : 'status-pill--cancelled'}`}>
                          {reg.status}
                        </span>
                      </td>
                      <td>
                        {reg.status === 'confirmed' ? (
                          <button
                            type="button"
                            className="btn btn--outline"
                            disabled={cancellingId === reg.id}
                            onClick={() => handleCancelRegistration(reg)}
                          >
                            {cancellingId === reg.id ? 'Cancelling…' : 'Cancel'}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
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
